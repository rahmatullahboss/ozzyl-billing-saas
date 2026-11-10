-- 041: COGS sidecar evidence, never a prerequisite for a valid bill.
-- No historical invoice is rewritten or backfilled with guessed catalog cost.
-- A00 owns this forward-only slot; subscription branches must rebase.
ALTER TABLE stock_movements ADD CONSTRAINT cogs_stock_movement_shop_identity
  UNIQUE(shop_id,id);

CREATE TABLE cogs_product_valuations (
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  unit_code TEXT NOT NULL CHECK(unit_code IN ('PCS','G','KG','ML','L','CM','M')),
  on_hand_base BIGINT NOT NULL CHECK(on_hand_base BETWEEN 0 AND 1000000000),
  unknown_base BIGINT NOT NULL CHECK(unknown_base BETWEEN 0 AND 1000000000),
  known_asset_minor BIGINT NOT NULL CHECK(known_asset_minor BETWEEN 0 AND 9007199254740991),
  version BIGINT NOT NULL DEFAULT 1 CHECK(version>=1),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK(unknown_base<=on_hand_base),
  CHECK(on_hand_base>0 OR known_asset_minor=0),
  PRIMARY KEY(shop_id,product_id),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id)
);
CREATE TABLE cogs_opening_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  physical_base BIGINT NOT NULL CHECK(physical_base BETWEEN 1 AND 1000000000),
  approved_asset_minor BIGINT NOT NULL CHECK(approved_asset_minor BETWEEN 0 AND 9007199254740991),
  evidence_reference TEXT NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 8 AND 150),
  approved_by UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id),
  UNIQUE(shop_id,id), UNIQUE(shop_id,product_id)
);
CREATE TABLE cogs_stock_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  stock_movement_id UUID NOT NULL,
  invoice_line_id UUID,
  source_purchase_receipt_line_id UUID,
  kind TEXT NOT NULL,
  physical_base BIGINT NOT NULL CHECK(physical_base BETWEEN -1000000000 AND 1000000000),
  on_hand_before BIGINT NOT NULL CHECK(on_hand_before BETWEEN 0 AND 1000000000),
  on_hand_after BIGINT NOT NULL CHECK(on_hand_after BETWEEN 0 AND 1000000000),
  valuation_version BIGINT NOT NULL CHECK(valuation_version>=1),
  asset_before BIGINT NOT NULL CHECK(asset_before BETWEEN 0 AND 9007199254740991),
  asset_after BIGINT NOT NULL CHECK(asset_after BETWEEN 0 AND 9007199254740991),
  unknown_before BIGINT NOT NULL CHECK(unknown_before BETWEEN 0 AND 1000000000),
  unknown_after BIGINT NOT NULL CHECK(unknown_after BETWEEN 0 AND 1000000000),
  cost_minor BIGINT CHECK(cost_minor BETWEEN 0 AND 9007199254740991),
  unknown_reason TEXT,
  source_evidence JSONB NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(source_evidence)='array'),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id),
  FOREIGN KEY(shop_id,stock_movement_id) REFERENCES stock_movements(shop_id,id),
  FOREIGN KEY(shop_id,invoice_line_id) REFERENCES invoice_lines(shop_id,id),
  FOREIGN KEY(shop_id,source_purchase_receipt_line_id,product_id)
    REFERENCES purchase_receipt_lines(shop_id,id,product_id),
  CHECK ((cost_minor IS NULL AND unknown_reason IS NOT NULL)
         OR (cost_minor IS NOT NULL AND unknown_reason IS NULL)),
  UNIQUE(shop_id,stock_movement_id), UNIQUE(shop_id,id)
);
CREATE INDEX cogs_stock_invoice ON cogs_stock_events(shop_id,invoice_line_id,recorded_at,id)
  WHERE invoice_line_id IS NOT NULL;
CREATE INDEX cogs_stock_product ON cogs_stock_events(shop_id,product_id,valuation_version);

DO $$
DECLARE name TEXT;
BEGIN
  FOREACH name IN ARRAY ARRAY[
    'cogs_product_valuations','cogs_opening_evidence','cogs_stock_events'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',name);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
      name||'_shop',name);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,ozzyl_app',name);
  END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE(version,on_hand_base,unknown_base,known_asset_minor,updated_at)
  ON cogs_product_valuations TO ozzyl_app;
GRANT SELECT,INSERT ON cogs_opening_evidence,cogs_stock_events TO ozzyl_app;

-- Runtime INSERT/UPDATE grants are needed for nested stock/opening triggers,
-- but generic app-role SQL must not forge a derived asset/coverage balance.
-- A normal direct DML executes valuation's own trigger at depth 1. Only a
-- validated upstream source trigger (movement/opening) can enter depth >=2.
-- Migration-owner maintenance stays explicit and privileged, never app-role.
CREATE FUNCTION cogs_guard_derived_valuation()
RETURNS trigger LANGUAGE plpgsql AS $cogs_valuation$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'COGS_VALUATION_DELETE_DENIED' USING ERRCODE='23514';
  END IF;
  IF current_user<>'ozzyl_owner' AND pg_trigger_depth()<2 THEN
    RAISE EXCEPTION 'COGS_DIRECT_VALUATION_WRITE_DENIED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $cogs_valuation$;
REVOKE ALL ON FUNCTION cogs_guard_derived_valuation() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER cogs_derived_valuation_guard
  BEFORE INSERT OR UPDATE OR DELETE ON cogs_product_valuations
  FOR EACH ROW EXECUTE FUNCTION cogs_guard_derived_valuation();

CREATE FUNCTION deny_cogs_history_rewrite()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'COGS_EVIDENCE_IMMUTABLE' USING ERRCODE='23514'; END $$;
REVOKE ALL ON FUNCTION deny_cogs_history_rewrite() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER cogs_opening_immutable BEFORE UPDATE OR DELETE ON cogs_opening_evidence
  FOR EACH ROW EXECUTE FUNCTION deny_cogs_history_rewrite();
CREATE TRIGGER cogs_stock_immutable BEFORE UPDATE OR DELETE ON cogs_stock_events
  FOR EACH ROW EXECUTE FUNCTION deny_cogs_history_rewrite();

-- Event snapshots may only be emitted by the same atomic stock-movement
-- transaction. Direct runtime INSERT of fabricated "known COGS" is denied.
CREATE FUNCTION cogs_guard_stock_evidence_append()
RETURNS trigger LANGUAGE plpgsql AS $cogs_append$
BEGIN
  IF current_user<>'ozzyl_owner' AND pg_trigger_depth()<2 THEN
    RAISE EXCEPTION 'COGS_DIRECT_SNAPSHOT_INSERT_DENIED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $cogs_append$;
REVOKE ALL ON FUNCTION cogs_guard_stock_evidence_append() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER cogs_stock_append_only_via_source
  BEFORE INSERT ON cogs_stock_events
  FOR EACH ROW EXECUTE FUNCTION cogs_guard_stock_evidence_append();

-- Verified opening evidence is explicit owner action with no stock delta.
CREATE FUNCTION cogs_opening_insert_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p RECORD; v RECORD;
BEGIN
  SELECT stock_on_hand,track_stock,unit_code INTO p FROM catalog_products
    WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
  IF NOT FOUND OR NOT p.track_stock OR p.stock_on_hand<>NEW.physical_base THEN
    RAISE EXCEPTION 'COGS_OPENING_STOCK_COUNT_MISMATCH' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM memberships WHERE shop_id=NEW.shop_id
      AND user_id=NEW.approved_by AND role='OWNER' AND active=true
      AND invite_revoked_at IS NULL) THEN
    RAISE EXCEPTION 'COGS_OPENING_NOT_OWNER_APPROVED' USING ERRCODE='23514';
  END IF;
  SELECT * INTO v FROM cogs_product_valuations
    WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR UPDATE;
  IF FOUND AND (v.known_asset_minor<>0 OR EXISTS(
    SELECT 1 FROM cogs_stock_events WHERE shop_id=NEW.shop_id
      AND product_id=NEW.product_id AND kind='PURCHASE')) THEN
    RAISE EXCEPTION 'COGS_OPENING_SOURCE_ALREADY_VALUED' USING ERRCODE='23514';
  END IF;
  NEW.id=gen_random_uuid(); NEW.recorded_at=clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER cogs_validate_opening BEFORE INSERT ON cogs_opening_evidence
  FOR EACH ROW EXECUTE FUNCTION cogs_opening_insert_guard();

-- Update valuation directly after the approved evidence has become immutable.
CREATE FUNCTION cogs_apply_approved_opening()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE unit TEXT;
BEGIN
  SELECT unit_code INTO unit FROM catalog_products
    WHERE shop_id=NEW.shop_id AND id=NEW.product_id;
  INSERT INTO cogs_product_valuations
    (shop_id,product_id,unit_code,on_hand_base,unknown_base,known_asset_minor,version)
  VALUES(NEW.shop_id,NEW.product_id,unit,NEW.physical_base,0,NEW.approved_asset_minor,1)
  ON CONFLICT (shop_id,product_id) DO UPDATE
    SET on_hand_base=NEW.physical_base,unknown_base=0,
      known_asset_minor=NEW.approved_asset_minor,version=cogs_product_valuations.version+1,
      updated_at=now();
  RETURN NULL;
END $$;
CREATE TRIGGER cogs_opening_apply AFTER INSERT ON cogs_opening_evidence
  FOR EACH ROW EXECUTE FUNCTION cogs_apply_approved_opening();

-- The book is sidecar-only. A failure can NEVER roll back valid stock or billing;
-- one trigger subtransaction rolls back *only* attempted valuation changes.
CREATE FUNCTION cogs_record_stock_movement()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v RECORD; unit TEXT; received_cost BIGINT;
        prior_cost BIGINT; recognized_cost BIGINT; next_asset BIGINT;
        next_unknown BIGINT; reason TEXT; evidence JSONB;
BEGIN
  BEGIN
    SELECT unit_code INTO unit FROM catalog_products
      WHERE shop_id=NEW.shop_id AND id=NEW.product_id;
    INSERT INTO cogs_product_valuations
      (shop_id,product_id,unit_code,on_hand_base,unknown_base,known_asset_minor)
    VALUES(NEW.shop_id,NEW.product_id,unit,NEW.before_pieces,NEW.before_pieces,0)
    ON CONFLICT (shop_id,product_id) DO NOTHING;
    SELECT * INTO v FROM cogs_product_valuations
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR UPDATE;

    next_asset:=v.known_asset_minor;
    next_unknown:=v.unknown_base;
    recognized_cost:=NULL;
    reason:='MISSING_COST_EVIDENCE';
    evidence:='[]'::jsonb;
    IF v.on_hand_base<>NEW.before_pieces OR v.unit_code<>unit THEN
      -- Older out-of-band inventory activity: coverage becomes unknown, not 0.
      next_asset:=0;next_unknown:=NEW.after_pieces;
      reason:='STALE_SOURCE_VERSION';
    ELSIF NEW.kind='PURCHASE' THEN
      SELECT l.received_cost_minor INTO received_cost
      FROM purchase_receipt_lines l
      JOIN purchase_receipts r ON r.shop_id=l.shop_id AND r.id=l.receipt_id
      WHERE l.shop_id=NEW.shop_id AND l.id=NEW.purchase_receipt_line_id
        AND l.product_id=NEW.product_id
        AND l.received_base_units=NEW.delta_pieces
        AND l.stock_before=NEW.before_pieces AND l.stock_after=NEW.after_pieces;
      IF NOT FOUND THEN
        next_asset:=0;next_unknown:=NEW.after_pieces;
        reason:='MISSING_RECEIPT_PROVENANCE';
      ELSE
        next_asset:=v.known_asset_minor+received_cost;
        -- A pre-existing unknown opening taints future WAC until owner approval
        -- or all stock is physically exhausted. Never invent historical cost.
        IF v.unknown_base>0 THEN next_unknown:=NEW.after_pieces; END IF;
        reason:='NON_SALE_PURCHASE_ASSET';
        evidence:=jsonb_build_array(jsonb_build_object(
          'kind','VERIFIED_RECEIPT','referenceId',NEW.purchase_receipt_line_id::text,
          'sourceVersion',NEW.id::text));
      END IF;
    ELSIF NEW.kind='SALE' THEN
      IF v.unknown_base=0 AND v.on_hand_base>0 AND
          v.known_asset_minor>=0 AND NEW.delta_pieces<0 THEN
        recognized_cost:=floor((2::numeric*v.known_asset_minor*
          (-NEW.delta_pieces)+v.on_hand_base)/(2::numeric*v.on_hand_base))::bigint;
        next_asset:=v.known_asset_minor-recognized_cost;
        next_unknown:=0;reason:=NULL;
        -- A stock pool may contain BOTH approved opening inventory and
        -- later verified purchases. The cost provenance must not erase either.
        -- If there are too many source records to prove completeness, fail
        -- closed to UNKNOWN, never present a partial provenance as full COGS.
        SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s."referenceId"),'[]'::jsonb)
          INTO evidence FROM (
          SELECT 'VERIFIED_RECEIPT'::text AS kind,
                 e.source_purchase_receipt_line_id::text AS "referenceId",
                 e.valuation_version::text AS "sourceVersion"
            FROM cogs_stock_events e
            WHERE e.shop_id=NEW.shop_id AND e.product_id=NEW.product_id
              AND e.kind='PURCHASE' AND e.source_purchase_receipt_line_id IS NOT NULL
          UNION ALL
          SELECT 'APPROVED_OPENING'::text AS kind,
                 o.id::text AS "referenceId",
                 o.recorded_at::text AS "sourceVersion"
            FROM cogs_opening_evidence o
            WHERE o.shop_id=NEW.shop_id AND o.product_id=NEW.product_id
          LIMIT 501
          ) s;
        IF jsonb_array_length(evidence)=0 OR jsonb_array_length(evidence)>500 THEN
          evidence:='[]'::jsonb;
          recognized_cost:=NULL;reason:='MISSING_COST_EVIDENCE';
          next_asset:=0;next_unknown:=NEW.after_pieces;
        END IF;
      ELSE
        reason:='MIXED_UNKNOWN_STOCK';next_unknown:=NEW.after_pieces;
      END IF;
    ELSIF NEW.kind='RETURN' THEN
      -- Restore previously recognized physical COGS only for an actual
      -- inspected/received tracked return. Never infer a current catalog cost
      -- or cash refund from the return. Cumulative half-up allocates the
      -- original immutable sale cost across several partial return events.
      IF v.unknown_base=0 AND NEW.invoice_line_id IS NOT NULL
          AND NEW.delta_pieces>0
          AND (NEW.order_return_id IS NOT NULL OR NEW.order_partial_return_id IS NOT NULL)
      THEN
        DECLARE
          sold_base BIGINT; sold_cost BIGINT; sale_count BIGINT; sale_evidence_count BIGINT;
          sale_cost_count BIGINT;
          returned_base BIGINT; returned_cost BIGINT; return_count BIGINT;
          return_evidence_count BIGINT; return_cost_count BIGINT;
          next_cumulative BIGINT; target_recovered BIGINT;
        BEGIN
          SELECT COALESCE(SUM(-m.delta_pieces),0),
                 COALESCE(SUM(e.cost_minor),0),COUNT(*),COUNT(e.id),COUNT(e.cost_minor)
          INTO sold_base,sold_cost,sale_count,sale_evidence_count,sale_cost_count
          FROM stock_movements m
          LEFT JOIN cogs_stock_events e
            ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
          WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
            AND m.product_id=NEW.product_id AND m.kind='SALE';

          SELECT COALESCE(SUM(m.delta_pieces),0),
                 COALESCE(SUM(e.cost_minor),0),COUNT(*),COUNT(e.id),COUNT(e.cost_minor)
          INTO returned_base,returned_cost,return_count,return_evidence_count,return_cost_count
          FROM stock_movements m
          LEFT JOIN cogs_stock_events e
            ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
          WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
            AND m.product_id=NEW.product_id AND m.kind='RETURN'
            AND m.id<>NEW.id;

          next_cumulative:=returned_base+NEW.delta_pieces;
          IF sold_base>0 AND next_cumulative<=sold_base
            AND sale_count=sale_evidence_count AND sale_count=sale_cost_count AND sale_count>0
            AND return_count=return_evidence_count AND return_count=return_cost_count
            AND returned_cost<=sold_cost
          THEN
            target_recovered:=floor((2::numeric*sold_cost*next_cumulative
                +sold_base)/(2::numeric*sold_base))::bigint;
            recognized_cost:=target_recovered-returned_cost;
            IF recognized_cost>=0 AND recognized_cost<=sold_cost-returned_cost THEN
              next_asset:=v.known_asset_minor+recognized_cost;
              next_unknown:=0;reason:=NULL;
              -- Carry the original verified receipt/opening source identities.
              -- An original SALE movement ID is NOT a purchase receipt.
              SELECT COALESCE(jsonb_agg(DISTINCT src.value),'[]'::jsonb)
              INTO evidence
              FROM stock_movements m JOIN cogs_stock_events e
                ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
              JOIN LATERAL jsonb_array_elements(e.source_evidence) src(value) ON true
              WHERE m.shop_id=NEW.shop_id AND m.invoice_line_id=NEW.invoice_line_id
                AND m.product_id=NEW.product_id AND m.kind='SALE'
                AND e.cost_minor IS NOT NULL;
              IF jsonb_array_length(evidence)=0 OR jsonb_array_length(evidence)>500 THEN
                recognized_cost:=NULL;reason:='MISSING_COST_EVIDENCE';
                next_asset:=v.known_asset_minor;next_unknown:=NEW.after_pieces;
              END IF;
            END IF;
          END IF;
        END;
      END IF;
      IF recognized_cost IS NULL THEN
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;
      END IF;
    ELSIF NEW.kind='VOID' THEN
      SELECT cost_minor INTO prior_cost FROM cogs_stock_events
        WHERE shop_id=NEW.shop_id AND stock_movement_id=NEW.reverses_id AND kind='SALE';
      IF FOUND AND prior_cost IS NOT NULL AND v.unknown_base=0 THEN
        recognized_cost:=prior_cost;reason:=NULL;next_asset:=v.known_asset_minor+prior_cost;
      ELSE
        reason:='LEGACY_NO_IMMUTABLE_SNAPSHOT';next_unknown:=NEW.after_pieces;
      END IF;
    ELSE
      -- Manual IN/OUT/CORRECTION/DAMAGE, uncertain returns or old stock:
      -- do not fabricate COGS without an authenticated immutable source.
      reason:='MISSING_COST_EVIDENCE';next_unknown:=NEW.after_pieces;
    END IF;
    IF NEW.after_pieces=0 THEN next_asset:=0;next_unknown:=0; END IF;
    IF next_asset<0 OR next_asset>9007199254740991 THEN
      RAISE EXCEPTION 'COGS_ASSET_BOUNDS' USING ERRCODE='23514';
    END IF;
    UPDATE cogs_product_valuations SET
      on_hand_base=NEW.after_pieces,unknown_base=next_unknown,
      known_asset_minor=next_asset,version=version+1,updated_at=now()
      WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id;
    INSERT INTO cogs_stock_events
      (shop_id,product_id,stock_movement_id,invoice_line_id,
       source_purchase_receipt_line_id,kind,physical_base,on_hand_before,on_hand_after,
       valuation_version,asset_before,asset_after,unknown_before,unknown_after,
       cost_minor,unknown_reason,source_evidence)
    VALUES (NEW.shop_id,NEW.product_id,NEW.id,NEW.invoice_line_id,
      NEW.purchase_receipt_line_id,NEW.kind,NEW.delta_pieces,
      NEW.before_pieces,NEW.after_pieces,v.version+1,
      v.known_asset_minor,next_asset,v.unknown_base,next_unknown,
      recognized_cost,reason,evidence);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'COGS_SIDECAR_SKIPPED: SQLSTATE %, event %, cause %',
      SQLSTATE,NEW.id,SQLERRM;
    -- Never prevent the clinical equivalent of a valid billing operation.
  END;
  RETURN NEW;
END $$;
CREATE TRIGGER cogs_nonblocking_after_stock_event
  AFTER INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION cogs_record_stock_movement();
