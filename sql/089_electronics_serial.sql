-- POS-ELEC-05 candidate schema. A00 must reserve a migration number and
-- verify migration/role checksums before inclusion in migration-manifest.ts.
-- Serial rows describe identifiable physical units; stock_movements remains
-- the ONLY quantity ledger. No historical serials are manufactured.
CREATE TABLE electronics_product_profiles (
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  manufacturer TEXT NOT NULL DEFAULT '' CHECK(length(manufacturer)<=120),
  brand TEXT NOT NULL DEFAULT '' CHECK(length(brand)<=120),
  model TEXT NOT NULL DEFAULT '' CHECK(length(model)<=120),
  serial_tracking_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  brand_warranty_months INTEGER NOT NULL DEFAULT 0 CHECK(brand_warranty_months BETWEEN 0 AND 120),
  shop_warranty_months INTEGER NOT NULL DEFAULT 0 CHECK(shop_warranty_months BETWEEN 0 AND 120),
  brand_terms TEXT NOT NULL DEFAULT '' CHECK(length(brand_terms)<=500),
  shop_terms TEXT NOT NULL DEFAULT '' CHECK(length(shop_terms)<=500),
  updated_by UUID NOT NULL REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,product_id),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id)
);
CREATE INDEX electronics_profiles_brand_model
 ON electronics_product_profiles(shop_id,lower(brand),lower(model));

CREATE TABLE electronics_serial_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  receipt_line_id UUID NOT NULL,
  serial_number TEXT NOT NULL CHECK(length(btrim(serial_number)) BETWEEN 4 AND 120),
  serial_key TEXT GENERATED ALWAYS AS (upper(btrim(serial_number))) STORED,
  state TEXT NOT NULL DEFAULT 'AVAILABLE'
    CHECK(state IN ('AVAILABLE','ALLOCATED','DELIVERED','RETURN_QUARANTINE','RETURN_NONSTOCK','SUPPLIER_RETURNED')),
  invoice_line_id UUID,
  handover_line_id UUID,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CHECK ((state='AVAILABLE' AND invoice_line_id IS NULL AND handover_line_id IS NULL)
    OR (state='SUPPLIER_RETURNED' AND invoice_line_id IS NULL)
    OR (state='ALLOCATED' AND invoice_line_id IS NOT NULL AND handover_line_id IS NULL)
    OR (state='DELIVERED' AND invoice_line_id IS NOT NULL)
    OR (state='RETURN_QUARANTINE' AND invoice_line_id IS NOT NULL)
    OR (state='RETURN_NONSTOCK' AND invoice_line_id IS NOT NULL)),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,serial_key),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id),
  FOREIGN KEY(shop_id,receipt_line_id,product_id)
    REFERENCES purchase_receipt_lines(shop_id,id,product_id),
  FOREIGN KEY(shop_id,invoice_line_id) REFERENCES invoice_lines(shop_id,id),
  FOREIGN KEY(shop_id,handover_line_id) REFERENCES invoice_handover_lines(shop_id,id)
);
CREATE INDEX electronics_units_product_available
 ON electronics_serial_units(shop_id,product_id,state,serial_key);
CREATE INDEX electronics_units_invoice ON electronics_serial_units(shop_id,invoice_line_id);

-- Immutable physical-unit movements, NOT another stock quantity ledger.
CREATE TABLE electronics_serial_events (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id UUID NOT NULL,
 unit_id UUID NOT NULL,
 event_type TEXT NOT NULL CHECK(event_type IN
  ('RECEIVED','ALLOCATED','DELIVERED','RELEASED','RETURNED','RESTOCKED','SUPPLIER_RETURNED','REPLACED')),
 invoice_line_id UUID,
 handover_line_id UUID,
 actor_user_id UUID NOT NULL REFERENCES users(id),
 note TEXT NOT NULL DEFAULT '' CHECK(length(note)<=400),
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(shop_id,unit_id) REFERENCES electronics_serial_units(shop_id,id),
 FOREIGN KEY(shop_id,invoice_line_id) REFERENCES invoice_lines(shop_id,id),
 FOREIGN KEY(shop_id,handover_line_id) REFERENCES invoice_handover_lines(shop_id,id)
);
CREATE INDEX electronics_serial_events_unit
 ON electronics_serial_events(shop_id,unit_id,recorded_at,id);

-- Historical sale-specific terms: one entitlement per serial/invoice line.
-- A later product policy edit or return never rewrites the original terms.
CREATE TABLE electronics_serial_warranties (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id UUID NOT NULL,
 unit_id UUID NOT NULL,
 invoice_line_id UUID NOT NULL,
 brand TEXT NOT NULL,
 model TEXT NOT NULL,
 brand_warranty_months INTEGER NOT NULL CHECK(brand_warranty_months BETWEEN 0 AND 120),
 shop_warranty_months INTEGER NOT NULL CHECK(shop_warranty_months BETWEEN 0 AND 120),
 brand_terms TEXT NOT NULL,
 shop_terms TEXT NOT NULL,
 started_at TIMESTAMPTZ,
 brand_expires_at TIMESTAMPTZ,
 shop_expires_at TIMESTAMPTZ,
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(shop_id,id),
 UNIQUE(shop_id,unit_id,invoice_line_id),
 CHECK ((started_at IS NULL AND brand_expires_at IS NULL AND shop_expires_at IS NULL)
    OR (started_at IS NOT NULL
       AND (brand_warranty_months=0 OR brand_expires_at>started_at)
       AND (shop_warranty_months=0 OR shop_expires_at>started_at))),
 FOREIGN KEY(shop_id,unit_id) REFERENCES electronics_serial_units(shop_id,id),
 FOREIGN KEY(shop_id,invoice_line_id) REFERENCES invoice_lines(shop_id,id)
);
CREATE INDEX electronics_serial_warranties_line
 ON electronics_serial_warranties(shop_id,invoice_line_id);

-- Per-serial claims can be checked against the original invoice entitlement.
ALTER TABLE warranty_claims ADD COLUMN serial_unit_id UUID;
ALTER TABLE warranty_claims ADD COLUMN serial_invoice_line_id UUID;
ALTER TABLE warranty_claims ADD CONSTRAINT warranty_claim_serial_line_scope_fk
 FOREIGN KEY(shop_id,serial_invoice_line_id) REFERENCES invoice_lines(shop_id,id);
ALTER TABLE warranty_claims ADD CONSTRAINT warranty_claim_serial_line_required
 CHECK(serial_unit_id IS NULL OR serial_invoice_line_id IS NOT NULL);
ALTER TABLE warranty_claims ADD CONSTRAINT warranty_claim_serial_unit_scope_fk
 FOREIGN KEY(shop_id,serial_unit_id) REFERENCES electronics_serial_units(shop_id,id);
CREATE INDEX warranty_claim_serial_unit ON warranty_claims(shop_id,serial_unit_id)
 WHERE serial_unit_id IS NOT NULL;

DO $elec_rls$ DECLARE t TEXT; BEGIN
 FOREACH t IN ARRAY ARRAY[
  'electronics_product_profiles','electronics_serial_units',
  'electronics_serial_events','electronics_serial_warranties'
 ] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',t||'_shop_scope',t);
  EXECUTE format('REVOKE ALL ON %I FROM PUBLIC,ozzyl_app',t);
 END LOOP;
END $elec_rls$;
GRANT SELECT,INSERT ON electronics_product_profiles TO ozzyl_app;
GRANT UPDATE(manufacturer,brand,model,serial_tracking_enabled,
 brand_warranty_months,shop_warranty_months,brand_terms,shop_terms,updated_by,updated_at)
 ON electronics_product_profiles TO ozzyl_app;
GRANT SELECT,INSERT ON electronics_serial_units TO ozzyl_app;
GRANT UPDATE(state,invoice_line_id,handover_line_id,changed_at)
 ON electronics_serial_units TO ozzyl_app;
GRANT SELECT,INSERT ON electronics_serial_events TO ozzyl_app;
GRANT SELECT,INSERT ON electronics_serial_warranties TO ozzyl_app;
GRANT UPDATE(started_at,brand_expires_at,shop_expires_at)
 ON electronics_serial_warranties TO ozzyl_app;

CREATE FUNCTION electronics_serial_provenance_guard() RETURNS trigger
LANGUAGE plpgsql AS $guard$ BEGIN
 IF ROW(NEW.id,NEW.shop_id,NEW.product_id,NEW.receipt_line_id,NEW.serial_number,NEW.acquired_at)
 IS DISTINCT FROM
 ROW(OLD.id,OLD.shop_id,OLD.product_id,OLD.receipt_line_id,OLD.serial_number,OLD.acquired_at)
 THEN RAISE EXCEPTION 'SERIAL_PROVENANCE_IMMUTABLE' USING ERRCODE='23514'; END IF;
 IF NOT (
   (OLD.state='AVAILABLE' AND NEW.state IN ('ALLOCATED','DELIVERED','SUPPLIER_RETURNED'))
   OR (OLD.state='ALLOCATED' AND NEW.state IN ('AVAILABLE','DELIVERED'))
   OR (OLD.state='DELIVERED' AND NEW.state IN('RETURN_QUARANTINE','RETURN_NONSTOCK'))
   OR (OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE')
 ) THEN RAISE EXCEPTION 'SERIAL_INVALID_TRANSITION' USING ERRCODE='23514'; END IF;
 NEW.changed_at=clock_timestamp();
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION electronics_serial_provenance_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER electronics_serial_transitions
 BEFORE UPDATE ON electronics_serial_units
 FOR EACH ROW EXECUTE FUNCTION electronics_serial_provenance_guard();

CREATE FUNCTION electronics_serial_event_immutable() RETURNS trigger
LANGUAGE plpgsql AS $immutable$ BEGIN
 RAISE EXCEPTION 'SERIAL_HISTORY_IMMUTABLE' USING ERRCODE='23514';
END $immutable$;
REVOKE ALL ON FUNCTION electronics_serial_event_immutable() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER electronics_serial_events_no_rewrite
 BEFORE UPDATE OR DELETE ON electronics_serial_events
 FOR EACH ROW EXECUTE FUNCTION electronics_serial_event_immutable();
CREATE TRIGGER electronics_serial_warranties_no_delete
 BEFORE DELETE ON electronics_serial_warranties
 FOR EACH ROW EXECUTE FUNCTION electronics_serial_event_immutable();

-- Warranty terms are immutable at original invoice allocation; activation
-- is one-way and only permitted after THIS exact serial's physical delivery.
CREATE FUNCTION electronics_serial_warranty_activation_guard() RETURNS trigger
LANGUAGE plpgsql AS $warranty_guard$
BEGIN
 IF OLD.started_at IS NOT NULL OR NEW.started_at IS NULL THEN
   RAISE EXCEPTION 'SERIAL_WARRANTY_ACTIVATION_ONCE' USING ERRCODE='23514';
 END IF;
 IF ROW(NEW.id,NEW.shop_id,NEW.unit_id,NEW.invoice_line_id,
        NEW.brand,NEW.model,NEW.brand_warranty_months,NEW.shop_warranty_months,
        NEW.brand_terms,NEW.shop_terms,NEW.recorded_at)
   IS DISTINCT FROM
   ROW(OLD.id,OLD.shop_id,OLD.unit_id,OLD.invoice_line_id,
        OLD.brand,OLD.model,OLD.brand_warranty_months,OLD.shop_warranty_months,
        OLD.brand_terms,OLD.shop_terms,OLD.recorded_at) THEN
   RAISE EXCEPTION 'SERIAL_WARRANTY_SNAPSHOT_IMMUTABLE' USING ERRCODE='23514';
 END IF;
 IF (NEW.brand_warranty_months=0 AND NEW.brand_expires_at IS NOT NULL)
    OR (NEW.brand_warranty_months>0 AND
      NEW.brand_expires_at IS DISTINCT FROM
        NEW.started_at+make_interval(months=>NEW.brand_warranty_months))
    OR (NEW.shop_warranty_months=0 AND NEW.shop_expires_at IS NOT NULL)
    OR (NEW.shop_warranty_months>0 AND
      NEW.shop_expires_at IS DISTINCT FROM
        NEW.started_at+make_interval(months=>NEW.shop_warranty_months)) THEN
   RAISE EXCEPTION 'SERIAL_WARRANTY_EXPIRY_MISMATCH' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM electronics_serial_units u WHERE
   u.shop_id=NEW.shop_id AND u.id=NEW.unit_id
   AND u.invoice_line_id=NEW.invoice_line_id AND u.state='DELIVERED') THEN
   RAISE EXCEPTION 'SERIAL_WARRANTY_HANDOVER_REQUIRED' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $warranty_guard$;
REVOKE ALL ON FUNCTION electronics_serial_warranty_activation_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER electronics_serial_warranty_activate_once
 BEFORE UPDATE ON electronics_serial_warranties
 FOR EACH ROW EXECUTE FUNCTION electronics_serial_warranty_activation_guard();

-- Enabling serial tracking for existing stocked goods is forbidden in the API.
-- It may only be enabled with zero stock and zero reservation, then every new
-- supplier GRN requires an exact physical-unit serial list. A00 must also
-- enforce corresponding invoice/stock-movement hooks before live activation.

-- Some serialized appliances have independent brand/showroom terms without
-- the optional legacy invoice-line policy. Their claim must rely on a REAL
-- delivered unit and an immutable serial warranty instead of fabricated
-- warranty_coverages history. Existing legacy coverage FKs remain intact.
ALTER TABLE warranty_claims ALTER COLUMN coverage_id DROP NOT NULL;
ALTER TABLE warranty_claims ADD CONSTRAINT warranty_claim_serial_or_coverage
 CHECK(coverage_id IS NOT NULL OR serial_unit_id IS NOT NULL);
CREATE UNIQUE INDEX warranty_claims_one_open_per_real_serial
 ON warranty_claims(shop_id,serial_unit_id)
 WHERE serial_unit_id IS NOT NULL AND status IN('OPEN','IN_REPAIR','REPLACEMENT_APPROVED');

-- Defense-in-depth: no direct SQL writer may enable serial tracking on
-- inventory whose actual per-unit provenance is unknown. Product rows are
-- locked first, matching the canonical purchase/checkout lock order.
CREATE FUNCTION electronics_serial_profile_guard() RETURNS trigger
LANGUAGE plpgsql AS $profile_guard$
DECLARE product RECORD; existing BOOLEAN; active_units INTEGER;
BEGIN
 SELECT track_stock,unit_code,stock_on_hand,reserved_pieces INTO product
 FROM catalog_products WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
 IF product IS NULL THEN RAISE EXCEPTION 'SERIAL_PRODUCT_MISSING' USING ERRCODE='23503'; END IF;
 existing:=TG_OP='UPDATE' AND OLD.serial_tracking_enabled;
 IF NEW.serial_tracking_enabled AND NOT existing THEN
   IF NOT product.track_stock OR product.unit_code<>'PCS'
       OR product.stock_on_hand<>0 OR product.reserved_pieces<>0 THEN
     RAISE EXCEPTION 'SERIAL_ENABLE_REQUIRES_EMPTY_TRACKED_PCS'
       USING ERRCODE='23514';
   END IF;
 END IF;
 IF existing AND NOT NEW.serial_tracking_enabled THEN
   SELECT count(*) INTO active_units FROM electronics_serial_units
     WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
     AND state<>'SUPPLIER_RETURNED';
   IF active_units>0 THEN
     RAISE EXCEPTION 'SERIAL_DISABLE_WITH_ACTIVE_UNITS' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END $profile_guard$;
REVOKE ALL ON FUNCTION electronics_serial_profile_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER electronics_profile_safe_enable
 BEFORE INSERT OR UPDATE ON electronics_product_profiles
 FOR EACH ROW EXECUTE FUNCTION electronics_serial_profile_guard();

-- At COMMIT, each canonical GRN line must contain precisely the distinct,
-- purchase-line-provenanced serials of the received tracked PCS count.
CREATE FUNCTION electronics_receipt_serial_count_guard() RETURNS trigger
LANGUAGE plpgsql AS $receive_guard$
DECLARE tracked BOOLEAN; count_units BIGINT;
BEGIN
 SELECT serial_tracking_enabled INTO tracked FROM electronics_product_profiles
 WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id;
 IF tracked THEN
   SELECT count(*) INTO count_units FROM electronics_serial_units
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
     AND receipt_line_id=NEW.id;
   IF count_units<>NEW.received_base_units THEN
     RAISE EXCEPTION 'SERIAL_GRN_COUNT_MISMATCH' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NULL;
END $receive_guard$;
REVOKE ALL ON FUNCTION electronics_receipt_serial_count_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER electronics_receipt_serial_count
 AFTER INSERT ON purchase_receipt_lines
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 EXECUTE FUNCTION electronics_receipt_serial_count_guard();

-- At COMMIT, each tracked invoice line must allocate exactly its physical
-- unit quantity. Handover-specific matching is checked independently below.
CREATE FUNCTION electronics_invoice_serial_count_guard() RETURNS trigger
LANGUAGE plpgsql AS $invoice_guard$
DECLARE tracked BOOLEAN; count_units BIGINT;
BEGIN
 IF NEW.product_id IS NULL THEN RETURN NULL; END IF;
 SELECT serial_tracking_enabled INTO tracked FROM electronics_product_profiles
 WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id;
 IF tracked THEN
   SELECT count(*) INTO count_units FROM electronics_serial_units
   WHERE shop_id=NEW.shop_id AND invoice_line_id=NEW.id
     AND product_id=NEW.product_id;
   IF NEW.quantity<>trunc(NEW.quantity) OR count_units<>NEW.quantity THEN
     RAISE EXCEPTION 'SERIAL_SALE_COUNT_MISMATCH' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NULL;
END $invoice_guard$;
REVOKE ALL ON FUNCTION electronics_invoice_serial_count_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER electronics_invoice_serial_count
 AFTER INSERT ON invoice_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 EXECUTE FUNCTION electronics_invoice_serial_count_guard();

CREATE FUNCTION electronics_handover_serial_count_guard() RETURNS trigger
LANGUAGE plpgsql AS $handover_guard$
DECLARE tracked BOOLEAN; line_product UUID; count_units BIGINT;
BEGIN
 SELECT il.product_id INTO line_product FROM invoice_lines il
 WHERE il.shop_id=NEW.shop_id AND il.id=NEW.invoice_line_id;
 SELECT serial_tracking_enabled INTO tracked FROM electronics_product_profiles
 WHERE shop_id=NEW.shop_id AND product_id=line_product;
 IF tracked THEN
   SELECT count(*) INTO count_units FROM electronics_serial_units
   WHERE shop_id=NEW.shop_id AND invoice_line_id=NEW.invoice_line_id
     AND handover_line_id=NEW.id AND state IN('DELIVERED','RETURN_QUARANTINE','RETURN_NONSTOCK');
   IF NEW.quantity<>trunc(NEW.quantity) OR count_units<>NEW.quantity THEN
     RAISE EXCEPTION 'SERIAL_HANDOVER_COUNT_MISMATCH' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NULL;
END $handover_guard$;
REVOKE ALL ON FUNCTION electronics_handover_serial_count_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER electronics_handover_serial_count
 AFTER INSERT ON invoice_handover_lines
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 EXECUTE FUNCTION electronics_handover_serial_count_guard();

-- Serial availability/allocated/quarantine physical count must equal the
-- existing catalog physical balance. No parallel inventory ledger is created.
CREATE FUNCTION electronics_physical_serial_count_guard() RETURNS trigger
LANGUAGE plpgsql AS $stock_guard$
DECLARE tracked BOOLEAN; count_units BIGINT; final_balance BIGINT;
BEGIN
 SELECT serial_tracking_enabled INTO tracked FROM electronics_product_profiles
 WHERE shop_id=NEW.shop_id AND product_id=NEW.id;
 IF tracked THEN
   SELECT count(*) INTO count_units FROM electronics_serial_units
     WHERE shop_id=NEW.shop_id AND product_id=NEW.id
       AND state IN('AVAILABLE','ALLOCATED','RETURN_QUARANTINE');
   SELECT stock_on_hand INTO final_balance FROM catalog_products
     WHERE shop_id=NEW.shop_id AND id=NEW.id;
   IF count_units<>final_balance THEN
     RAISE EXCEPTION 'SERIAL_PHYSICAL_STOCK_MISMATCH' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NULL;
END $stock_guard$;
REVOKE ALL ON FUNCTION electronics_physical_serial_count_guard() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER electronics_physical_serial_count
 AFTER UPDATE OF stock_on_hand ON catalog_products
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 EXECUTE FUNCTION electronics_physical_serial_count_guard();

-- Every unit insertion/transition requires an event in the same transaction.
CREATE FUNCTION electronics_serial_event_required() RETURNS trigger
LANGUAGE plpgsql AS $serial_event_guard$
DECLARE required_event TEXT;
BEGIN
 IF TG_OP='INSERT' THEN required_event:='RECEIVED';
 ELSIF OLD.state='AVAILABLE' AND NEW.state='ALLOCATED' THEN required_event:='ALLOCATED';
 ELSIF OLD.state='AVAILABLE' AND NEW.state='DELIVERED' THEN required_event:='DELIVERED';
 ELSIF OLD.state='ALLOCATED' AND NEW.state='DELIVERED' THEN required_event:='DELIVERED';
 ELSIF OLD.state='ALLOCATED' AND NEW.state='AVAILABLE' THEN required_event:='RELEASED';
 ELSIF OLD.state='DELIVERED' AND NEW.state IN('RETURN_QUARANTINE','RETURN_NONSTOCK') THEN required_event:='RETURNED';
 ELSIF OLD.state='RETURN_QUARANTINE' AND NEW.state='AVAILABLE' THEN required_event:='RESTOCKED';
 ELSIF NEW.state='SUPPLIER_RETURNED' THEN required_event:='SUPPLIER_RETURNED';
 ELSE RAISE EXCEPTION 'SERIAL_EVENT_INVALID_TRANSITION' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM electronics_serial_events e
   WHERE e.shop_id=NEW.shop_id AND e.unit_id=NEW.id
     AND e.event_type=required_event AND e.recorded_at>=NEW.changed_at) THEN
   RAISE EXCEPTION 'SERIAL_EVENT_REQUIRED' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $serial_event_guard$;
REVOKE ALL ON FUNCTION electronics_serial_event_required() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER electronics_serial_has_event
 AFTER INSERT OR UPDATE ON electronics_serial_units
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 EXECUTE FUNCTION electronics_serial_event_required();

CREATE TRIGGER electronics_serial_unit_no_delete
 BEFORE DELETE ON electronics_serial_units
 FOR EACH ROW EXECUTE FUNCTION electronics_serial_event_immutable();
