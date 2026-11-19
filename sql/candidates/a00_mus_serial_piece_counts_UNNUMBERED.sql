-- A00 MUS/ELEC P0 forward-only review candidate. UNNUMBERED and NOT in migration manifest.
-- Apply ONLY to an isolated disposable PostgreSQL 18 database pending complete
-- installed-ledger audit, independent exact-SHA certification and approval.
-- Preserves 097_electronics_serial.sql bytes and both existing constraint triggers.
-- Replaces only their functions: count physical serialized PCS against the immutable
-- selling-unit invoice snapshot (Carton/Box/Piece), not commercial pack count.
CREATE OR REPLACE FUNCTION electronics_invoice_serial_count_guard() RETURNS trigger
LANGUAGE plpgsql AS $mus_serial_invoice$
DECLARE
  tracked boolean;
  count_units bigint;
  expected_units numeric;
BEGIN
  IF NEW.product_id IS NULL THEN RETURN NULL; END IF;
  SELECT serial_tracking_enabled INTO tracked
    FROM electronics_product_profiles
    WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id;
  IF tracked THEN
    IF NEW.unit_code IS DISTINCT FROM 'PCS'
       OR NEW.bundle_base_factor IS NOT NULL
       OR NEW.scale_base_units IS NOT NULL THEN
      RAISE EXCEPTION 'SERIAL_PHYSICAL_PCS_SNAPSHOT_REQUIRED' USING ERRCODE='23514';
    END IF;
    IF (NEW.selling_unit_id IS NULL)<>(NEW.selling_factor IS NULL)
       OR (NEW.selling_unit_id IS NULL)<>(NEW.base_stock_units IS NULL) THEN
      RAISE EXCEPTION 'SERIAL_SELLING_SNAPSHOT_INCOMPLETE' USING ERRCODE='23514';
    END IF;
    expected_units:=NEW.quantity*COALESCE(NEW.selling_factor,1);
    IF NEW.selling_unit_id IS NOT NULL
       AND NEW.base_stock_units IS DISTINCT FROM expected_units THEN
      RAISE EXCEPTION 'SERIAL_SELLING_SNAPSHOT_MISMATCH' USING ERRCODE='23514';
    END IF;
    SELECT count(*) INTO count_units FROM electronics_serial_units
      WHERE shop_id=NEW.shop_id AND invoice_line_id=NEW.id
        AND product_id=NEW.product_id;
    IF expected_units IS NULL OR expected_units<1
       OR expected_units<>trunc(expected_units) OR count_units<>expected_units THEN
      RAISE EXCEPTION 'SERIAL_SALE_COUNT_MISMATCH' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $mus_serial_invoice$;

CREATE OR REPLACE FUNCTION electronics_handover_serial_count_guard() RETURNS trigger
LANGUAGE plpgsql AS $mus_serial_handover$
DECLARE
  tracked boolean;
  line_product uuid;
  line_unit text;
  line_id uuid;
  line_factor bigint;
  line_base bigint;
  line_qty numeric;
  line_bundle bigint;
  line_scale bigint;
  expected_units numeric;
  count_units bigint;
BEGIN
  SELECT il.product_id,il.unit_code,il.selling_unit_id,
         il.selling_factor,il.base_stock_units,il.quantity,
         il.bundle_base_factor,il.scale_base_units
    INTO line_product,line_unit,line_id,line_factor,line_base,line_qty,
         line_bundle,line_scale
  FROM invoice_lines il
  WHERE il.shop_id=NEW.shop_id AND il.id=NEW.invoice_line_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SERIAL_HANDOVER_ORIGINAL_LINE_MISSING' USING ERRCODE='23514';
  END IF;
  SELECT serial_tracking_enabled INTO tracked
    FROM electronics_product_profiles
    WHERE shop_id=NEW.shop_id AND product_id=line_product;
  IF tracked THEN
    IF line_unit IS DISTINCT FROM 'PCS'
       OR line_bundle IS NOT NULL OR line_scale IS NOT NULL THEN
      RAISE EXCEPTION 'SERIAL_PHYSICAL_PCS_SNAPSHOT_REQUIRED' USING ERRCODE='23514';
    END IF;
    IF (line_id IS NULL)<>(line_factor IS NULL)
       OR (line_id IS NULL)<>(line_base IS NULL) THEN
      RAISE EXCEPTION 'SERIAL_SELLING_SNAPSHOT_INCOMPLETE' USING ERRCODE='23514';
    END IF;
    IF line_id IS NOT NULL AND line_base IS DISTINCT FROM (line_qty*line_factor) THEN
      RAISE EXCEPTION 'SERIAL_SELLING_SNAPSHOT_MISMATCH' USING ERRCODE='23514';
    END IF;
    expected_units:=NEW.quantity*COALESCE(line_factor,1);
    SELECT count(*) INTO count_units FROM electronics_serial_units
      WHERE shop_id=NEW.shop_id AND invoice_line_id=NEW.invoice_line_id
        AND handover_line_id=NEW.id
        AND state IN('DELIVERED','RETURN_QUARANTINE','RETURN_NONSTOCK');
    IF expected_units IS NULL OR expected_units<1
       OR expected_units<>trunc(expected_units) OR count_units<>expected_units THEN
      RAISE EXCEPTION 'SERIAL_HANDOVER_COUNT_MISMATCH' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NULL;
END $mus_serial_handover$;

-- Function ACLs, triggers, FORCE RLS and canonical invoice/stock writers remain unchanged.
-- No COMMIT, grants, activation or data mutation are introduced in this candidate.
