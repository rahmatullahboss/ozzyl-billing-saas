-- 066 CANDIDATE (A00 must reserve number before main integration).
-- Shop-scoped warranty coverage snapshots are non-financial.
-- No historic invoice, payment, delivery, inventory or refund row is rewritten.
CREATE TABLE warranty_product_policies (
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  duration_months INTEGER NOT NULL CHECK(duration_months BETWEEN 0 AND 120),
  provider TEXT NOT NULL CHECK(provider IN ('SHOP','BRAND')),
  terms TEXT NOT NULL DEFAULT '' CHECK(char_length(terms)<=500),
  updated_by UUID NOT NULL REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,product_id),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id)
);
CREATE INDEX warranty_policy_enabled ON warranty_product_policies(shop_id,product_id)
  WHERE duration_months>0;

CREATE TABLE warranty_coverages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  invoice_line_id UUID NOT NULL,
  product_id UUID NOT NULL,
  product_name TEXT NOT NULL,
  quantity NUMERIC(12,3) NOT NULL CHECK(quantity>0),
  duration_months INTEGER NOT NULL CHECK(duration_months BETWEEN 1 AND 120),
  provider TEXT NOT NULL CHECK(provider IN ('SHOP','BRAND')),
  terms TEXT NOT NULL CHECK(char_length(terms)<=500),
  started_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CHECK((started_at IS NULL)=(expires_at IS NULL)),
  CHECK(expires_at IS NULL OR expires_at>started_at),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,invoice_line_id),
  FOREIGN KEY(shop_id,invoice_id,invoice_line_id)
    REFERENCES invoice_lines(shop_id,invoice_id,id),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id)
);
CREATE INDEX warranty_coverage_search ON warranty_coverages(shop_id,invoice_id,expires_at);
CREATE INDEX warranty_coverage_product ON warranty_coverages(shop_id,product_id,recorded_at DESC);

CREATE TABLE warranty_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  coverage_id UUID NOT NULL,
  serial_number TEXT CHECK(serial_number IS NULL OR char_length(serial_number) BETWEEN 1 AND 120),
  complaint TEXT NOT NULL CHECK(char_length(btrim(complaint)) BETWEEN 5 AND 800),
  status TEXT NOT NULL DEFAULT 'OPEN'
    CHECK(status IN ('OPEN','IN_REPAIR','REPLACEMENT_APPROVED','RESOLVED','REJECTED')),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(shop_id,id),
  FOREIGN KEY(shop_id,coverage_id) REFERENCES warranty_coverages(shop_id,id)
);
CREATE INDEX warranty_claims_queue ON warranty_claims(shop_id,status,updated_at DESC);
-- Never allow two simultaneous claims for the same item/serial in a bill line.
CREATE UNIQUE INDEX warranty_claims_one_open_per_serial
  ON warranty_claims(shop_id,coverage_id,COALESCE(serial_number,''))
  WHERE status IN ('OPEN','IN_REPAIR','REPLACEMENT_APPROVED');

CREATE TABLE warranty_claim_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  claim_id UUID NOT NULL,
  status TEXT NOT NULL
    CHECK(status IN ('OPEN','IN_REPAIR','REPLACEMENT_APPROVED','RESOLVED','REJECTED')),
  note TEXT NOT NULL CHECK(char_length(btrim(note)) BETWEEN 3 AND 800),
  actor_user_id UUID NOT NULL REFERENCES users(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,claim_id) REFERENCES warranty_claims(shop_id,id)
);
CREATE INDEX warranty_claim_event_history ON warranty_claim_events(shop_id,claim_id,recorded_at,id);

DO $warranty_tenant$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'warranty_product_policies','warranty_coverages','warranty_claims','warranty_claim_events'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',tbl||'_shop_scope',tbl);
    EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC,ozzyl_app',tbl);
  END LOOP;
END $warranty_tenant$;

GRANT SELECT,INSERT ON warranty_product_policies TO ozzyl_app;
GRANT UPDATE(duration_months,provider,terms,updated_by,updated_at)
  ON warranty_product_policies TO ozzyl_app;
GRANT SELECT ON warranty_coverages TO ozzyl_app;
GRANT SELECT,INSERT ON warranty_claims TO ozzyl_app;
GRANT UPDATE(status,updated_at) ON warranty_claims TO ozzyl_app;
GRANT SELECT,INSERT ON warranty_claim_events TO ozzyl_app;

-- SECURITY DEFINER is limited to trigger invocation: generic POS SQL cannot
-- insert or rewrite a warranty entitlement. Captures the policy as it stood at
-- invoice-line creation, inside the existing atomic checkout transaction.
CREATE FUNCTION warranty_capture_invoice_line() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $capture$
BEGIN
  IF NEW.product_id IS NULL THEN RETURN NEW; END IF;
  INSERT INTO warranty_coverages(
    shop_id,invoice_id,invoice_line_id,product_id,product_name,quantity,
    duration_months,provider,terms,started_at,expires_at
  )
  SELECT NEW.shop_id,NEW.invoice_id,NEW.id,NEW.product_id,NEW.description,NEW.quantity,
    p.duration_months,p.provider,p.terms,
    CASE WHEN i.tracked_order AND NEW.requires_delivery THEN NULL ELSE i.created_at END,
    CASE WHEN i.tracked_order AND NEW.requires_delivery THEN NULL
      ELSE i.created_at+make_interval(months=>p.duration_months) END
  FROM warranty_product_policies p
  JOIN invoices i ON i.shop_id=NEW.shop_id AND i.id=NEW.invoice_id
  WHERE p.shop_id=NEW.shop_id AND p.product_id=NEW.product_id
    AND p.duration_months>0;
  RETURN NEW;
END $capture$;
REVOKE ALL ON FUNCTION warranty_capture_invoice_line() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER warranty_invoice_line_snapshot
  AFTER INSERT ON invoice_lines FOR EACH ROW
  EXECUTE FUNCTION warranty_capture_invoice_line();

-- Tracked-delivery coverage begins on the first verified handover. A later
-- partial handover does not rewrite the initial entitlement or its terms.
-- Per-unit staggered handover dates require a separately reviewed serial-unit model.
CREATE FUNCTION warranty_start_on_handover() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $handover$
DECLARE handed_date DATE;
BEGIN
  SELECT h.handed_over_on INTO handed_date FROM invoice_handovers h
    WHERE h.shop_id=NEW.shop_id AND h.id=NEW.handover_id AND h.invoice_id=NEW.invoice_id;
  IF handed_date IS NULL THEN
    RAISE EXCEPTION 'WARRANTY_HANDOVER_PARENT_MISSING' USING ERRCODE='23503';
  END IF;
  UPDATE warranty_coverages w
    SET started_at=(handed_date::timestamp AT TIME ZONE 'Asia/Dhaka'),
        expires_at=(handed_date::timestamp AT TIME ZONE 'Asia/Dhaka')
          +make_interval(months=>w.duration_months)
    WHERE w.shop_id=NEW.shop_id AND w.invoice_line_id=NEW.invoice_line_id
      AND w.invoice_id=NEW.invoice_id AND w.started_at IS NULL;
  RETURN NEW;
END $handover$;
REVOKE ALL ON FUNCTION warranty_start_on_handover() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER warranty_handover_activation
  AFTER INSERT ON invoice_handover_lines FOR EACH ROW
  EXECUTE FUNCTION warranty_start_on_handover();

-- Historical coverage and claim events are append-only, even under direct
-- generic-app SQL access. Only the activation trigger can set start/end.
CREATE FUNCTION warranty_reject_history_change() RETURNS trigger
LANGUAGE plpgsql AS $immutable$
BEGIN
  RAISE EXCEPTION 'WARRANTY_HISTORY_IMMUTABLE' USING ERRCODE='23514';
END $immutable$;
REVOKE ALL ON FUNCTION warranty_reject_history_change() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER warranty_events_immutable
  BEFORE UPDATE OR DELETE ON warranty_claim_events
  FOR EACH ROW EXECUTE FUNCTION warranty_reject_history_change();
CREATE TRIGGER warranty_coverage_immutable
  BEFORE DELETE ON warranty_coverages
  FOR EACH ROW EXECUTE FUNCTION warranty_reject_history_change();

-- Defense in depth: an ordinary application connection must not bypass
-- canonical service lifecycle by directly flipping a claim status. This
-- preserves evidence even when the API transaction is bypassed or buggy.
CREATE FUNCTION warranty_claim_transition_guard() RETURNS trigger
LANGUAGE plpgsql AS $warranty_status$
BEGIN
  IF ROW(NEW.shop_id,NEW.id,NEW.coverage_id,NEW.serial_number,
         NEW.complaint,NEW.created_by,NEW.created_at)
      IS DISTINCT FROM
     ROW(OLD.shop_id,OLD.id,OLD.coverage_id,OLD.serial_number,
         OLD.complaint,OLD.created_by,OLD.created_at) THEN
    RAISE EXCEPTION 'WARRANTY_CLAIM_IDENTITY_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  IF NOT (
    (OLD.status='OPEN' AND NEW.status IN ('IN_REPAIR','REPLACEMENT_APPROVED','REJECTED'))
    OR (OLD.status='IN_REPAIR' AND NEW.status IN ('REPLACEMENT_APPROVED','RESOLVED','REJECTED'))
    OR (OLD.status='REPLACEMENT_APPROVED' AND NEW.status IN ('RESOLVED','REJECTED'))
  ) THEN
    RAISE EXCEPTION 'WARRANTY_CLAIM_INVALID_TRANSITION' USING ERRCODE='23514';
  END IF;
  NEW.updated_at=clock_timestamp();
  RETURN NEW;
END $warranty_status$;
REVOKE ALL ON FUNCTION warranty_claim_transition_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER warranty_claim_transition_check
  BEFORE UPDATE ON warranty_claims FOR EACH ROW
  EXECUTE FUNCTION warranty_claim_transition_guard();

-- Every creation and status transition requires a matching append-only
-- service event in the SAME transaction. Deferred validation permits the
-- API to update status and then insert its canonical audit note.
CREATE FUNCTION warranty_claim_event_required() RETURNS trigger
LANGUAGE plpgsql AS $warranty_event$
BEGIN
  IF NOT EXISTS(
    SELECT 1 FROM warranty_claim_events e
    WHERE e.shop_id=NEW.shop_id AND e.claim_id=NEW.id
      AND e.status=NEW.status AND e.recorded_at>=NEW.updated_at
  ) THEN
    RAISE EXCEPTION 'WARRANTY_CLAIM_EVENT_REQUIRED' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $warranty_event$;
REVOKE ALL ON FUNCTION warranty_claim_event_required() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER warranty_claim_has_event
  AFTER INSERT OR UPDATE ON warranty_claims
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION warranty_claim_event_required();

-- No retroactive guessing: old invoices have no automatically generated coverages.
-- No stock or financial mutation is implied by REPLACEMENT_APPROVED / RESOLVED.
