-- 092: Pharmacy original-lot stock custody, additive and fail closed.
-- No medicine can be sold merely because its product was imported from HMS/MedEx.
-- The single canonical catalog_products balance and stock_movements writer remain
-- authoritative; batch events are mandatory evidence for opt-in products only.
CREATE TABLE IF NOT EXISTS pharmacy_global_authority(
  singleton_id INTEGER PRIMARY KEY DEFAULT 1 CHECK(singleton_id=1),
  approved BOOLEAN NOT NULL DEFAULT false,
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  CHECK(NOT approved OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
INSERT INTO pharmacy_global_authority(singleton_id,approved)
 VALUES(1,false) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS pharmacy_product_controls(
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  legal_class TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK(legal_class IN('UNKNOWN','OTC','PRESCRIPTION','RESTRICTED')),
  regulatory_reference TEXT,
  regulatory_verified_by UUID REFERENCES users(id),
  regulatory_verified_at TIMESTAMPTZ,
  enabled BOOLEAN NOT NULL DEFAULT false,
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,product_id),
  FOREIGN KEY(shop_id,product_id)
    REFERENCES catalog_products(shop_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK(NOT enabled OR (legal_class='OTC'
    AND length(btrim(regulatory_reference)) BETWEEN 8 AND 240
    AND regulatory_verified_by IS NOT NULL AND regulatory_verified_at IS NOT NULL
    AND approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS pharmacy_operator_approvals(
  shop_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id),
  verified_by UUID NOT NULL REFERENCES users(id),
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  active BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY(shop_id,user_id),
  FOREIGN KEY(shop_id) REFERENCES shops(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS pharmacy_batches(
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  batch_number TEXT NOT NULL
    CHECK(length(btrim(batch_number)) BETWEEN 2 AND 80 AND batch_number=btrim(batch_number)),
  expires_on DATE NOT NULL,
  saleable_pieces BIGINT NOT NULL DEFAULT 0 CHECK(saleable_pieces BETWEEN 0 AND 1000000000),
  quarantined_pieces BIGINT NOT NULL DEFAULT 0 CHECK(quarantined_pieces BETWEEN 0 AND 1000000000),
  recalled BOOLEAN NOT NULL DEFAULT false,
  evidence_reference TEXT NOT NULL CHECK(length(btrim(evidence_reference)) BETWEEN 8 AND 240),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  UNIQUE(shop_id,product_id,id),
  UNIQUE(shop_id,product_id,evidence_reference),
  FOREIGN KEY(shop_id,product_id)
    REFERENCES pharmacy_product_controls(shop_id,product_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK(saleable_pieces+quarantined_pieces<=1000000000)
);
CREATE INDEX IF NOT EXISTS pharmacy_batches_fefo ON pharmacy_batches
  (shop_id,product_id,expires_on,id)
  WHERE saleable_pieces>0 AND NOT recalled;

CREATE TABLE IF NOT EXISTS pharmacy_batch_events(
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  batch_id UUID NOT NULL,
  stock_movement_id UUID NOT NULL,
  original_sale_event_id UUID,
  kind TEXT NOT NULL CHECK(kind IN('RECEIVE','SALE','QUARANTINE_RETURN')),
  pieces BIGINT NOT NULL CHECK(pieces BETWEEN 1 AND 1000000000),
  saleable_delta BIGINT NOT NULL CHECK(saleable_delta BETWEEN -1000000000 AND 1000000000),
  quarantine_delta BIGINT NOT NULL CHECK(quarantine_delta BETWEEN 0 AND 1000000000),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,id),
  UNIQUE(shop_id,stock_movement_id,batch_id),
  FOREIGN KEY(shop_id,product_id,batch_id)
    REFERENCES pharmacy_batches(shop_id,product_id,id)
    ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,stock_movement_id)
    REFERENCES stock_movements(shop_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,original_sale_event_id)
    REFERENCES pharmacy_batch_events(shop_id,id) ON DELETE RESTRICT,
  CHECK(
    (kind='RECEIVE' AND saleable_delta=pieces AND quarantine_delta=0
      AND original_sale_event_id IS NULL)
    OR (kind='SALE' AND saleable_delta=-pieces AND quarantine_delta=0
      AND original_sale_event_id IS NULL)
    OR (kind='QUARANTINE_RETURN' AND saleable_delta=0 AND quarantine_delta=pieces
      AND original_sale_event_id IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS pharmacy_batch_event_sale_source
 ON pharmacy_batch_events(shop_id,original_sale_event_id)
 WHERE original_sale_event_id IS NOT NULL;

ALTER TABLE pharmacy_product_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_product_controls FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_product_shop ON pharmacy_product_controls FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE pharmacy_operator_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_operator_approvals FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_operator_shop ON pharmacy_operator_approvals FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE pharmacy_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_batch_shop ON pharmacy_batches FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE pharmacy_batch_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE pharmacy_batch_events FORCE ROW LEVEL SECURITY;
CREATE POLICY pharmacy_event_shop ON pharmacy_batch_events FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

-- Generic billing role cannot self-certify legal status, operator authorizations
-- or global pharmacy policy; all three require an independent authority.
REVOKE ALL ON pharmacy_global_authority,pharmacy_product_controls,
 pharmacy_operator_approvals,pharmacy_batches,pharmacy_batch_events
 FROM PUBLIC,ozzyl_app;
GRANT SELECT ON pharmacy_global_authority,pharmacy_product_controls,
 pharmacy_operator_approvals,pharmacy_batches,pharmacy_batch_events TO ozzyl_app;
GRANT INSERT ON pharmacy_batches TO ozzyl_app;

CREATE OR REPLACE FUNCTION pharmacy092_guard_policy_activation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE p record; n bigint; g boolean;
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'PHARMACY_POLICY_DELETE_FORBIDDEN' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' AND
     (ROW(NEW.shop_id,NEW.product_id,NEW.legal_class,NEW.regulatory_reference,
          NEW.regulatory_verified_by,NEW.regulatory_verified_at)
       IS DISTINCT FROM
      ROW(OLD.shop_id,OLD.product_id,OLD.legal_class,OLD.regulatory_reference,
          OLD.regulatory_verified_by,OLD.regulatory_verified_at))
    THEN RAISE EXCEPTION 'PHARMACY_APPROVED_IDENTITY_PINNED' USING ERRCODE='23514';
  END IF;
  IF NEW.enabled THEN
    SELECT * INTO p FROM catalog_products
      WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
    SELECT approved INTO g FROM pharmacy_global_authority WHERE singleton_id=1;
    IF p.id IS NULL OR NOT p.active OR NOT p.track_stock OR p.unit_code<>'PCS'
      OR NOT coalesce(g,false) OR NEW.legal_class<>'OTC'
      THEN RAISE EXCEPTION 'PHARMACY_ACTIVATION_NOT_APPROVED' USING ERRCODE='23514';
    END IF;
    SELECT COALESCE(SUM(saleable_pieces+quarantined_pieces),0) INTO n
     FROM pharmacy_batches
     WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id;
    IF n<>p.stock_on_hand THEN
      RAISE EXCEPTION 'PHARMACY_OPENING_BATCH_STOCK_MISMATCH' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy092_guard_policy_activation() FROM PUBLIC;
DROP TRIGGER IF EXISTS pharmacy092_policy_guard ON pharmacy_product_controls;
CREATE TRIGGER pharmacy092_policy_guard
 BEFORE INSERT OR UPDATE OR DELETE ON pharmacy_product_controls
 FOR EACH ROW EXECUTE FUNCTION pharmacy092_guard_policy_activation();

CREATE OR REPLACE FUNCTION pharmacy092_guard_batch_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
BEGIN
  IF TG_OP='DELETE' OR
     ROW(NEW.shop_id,NEW.id,NEW.product_id,NEW.batch_number,NEW.expires_on,
         NEW.evidence_reference,NEW.created_by,NEW.created_at)
       IS DISTINCT FROM
     ROW(OLD.shop_id,OLD.id,OLD.product_id,OLD.batch_number,OLD.expires_on,
         OLD.evidence_reference,OLD.created_by,OLD.created_at)
   THEN RAISE EXCEPTION 'PHARMACY_BATCH_IDENTITY_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy092_guard_batch_identity() FROM PUBLIC;
DROP TRIGGER IF EXISTS pharmacy092_batch_identity ON pharmacy_batches;
CREATE TRIGGER pharmacy092_batch_identity BEFORE UPDATE OR DELETE
 ON pharmacy_batches FOR EACH ROW EXECUTE FUNCTION pharmacy092_guard_batch_identity();

CREATE OR REPLACE FUNCTION pharmacy092_guard_batch_insert() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
BEGIN
  IF NEW.saleable_pieces<>0 OR NEW.quarantined_pieces<>0
    THEN RAISE EXCEPTION 'PHARMACY_BATCH_OPENING_STOCK_FORBIDDEN' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pharmacy_product_controls c
     WHERE c.shop_id=NEW.shop_id AND c.product_id=NEW.product_id AND c.enabled)
    THEN RAISE EXCEPTION 'PHARMACY_BATCH_PRODUCT_NOT_ENABLED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy092_guard_batch_insert() FROM PUBLIC;
DROP TRIGGER IF EXISTS pharmacy092_batch_insert ON pharmacy_batches;
CREATE TRIGGER pharmacy092_batch_insert BEFORE INSERT ON pharmacy_batches
 FOR EACH ROW EXECUTE FUNCTION pharmacy092_guard_batch_insert();

CREATE OR REPLACE FUNCTION pharmacy092_events_immutable() RETURNS trigger
LANGUAGE plpgsql AS $func$
BEGIN RAISE EXCEPTION 'PHARMACY_BATCH_EVENTS_IMMUTABLE' USING ERRCODE='23514'; END $func$;
DROP TRIGGER IF EXISTS pharmacy092_events_guard ON pharmacy_batch_events;
CREATE TRIGGER pharmacy092_events_guard BEFORE UPDATE OR DELETE ON pharmacy_batch_events
 FOR EACH ROW EXECUTE FUNCTION pharmacy092_events_immutable();

-- A merchant cannot disable tracking or convert an enrolled medicine into a
-- non-tablet unit while original-lot custody remains authoritative.
CREATE OR REPLACE FUNCTION pharmacy092_guard_catalog_dimensions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
BEGIN
  IF EXISTS(SELECT 1 FROM pharmacy_product_controls c
    WHERE c.shop_id=OLD.shop_id AND c.product_id=OLD.id)
   AND (NOT NEW.track_stock OR NEW.unit_code<>'PCS') THEN
    RAISE EXCEPTION 'PHARMACY_PRODUCT_TRACKING_PINNED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy092_guard_catalog_dimensions() FROM PUBLIC;
DROP TRIGGER IF EXISTS pharmacy092_catalog_dimensions ON catalog_products;
CREATE TRIGGER pharmacy092_catalog_dimensions
 BEFORE UPDATE OF track_stock,unit_code ON catalog_products FOR EACH ROW
 EXECUTE FUNCTION pharmacy092_guard_catalog_dimensions();

-- No independent stock writer: process the immutable canonical movement only.
-- On any error, PostgreSQL rolls back the entire invoice/stock/finance txn.
CREATE OR REPLACE FUNCTION pharmacy092_apply_canonical_movement() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE ctrl record; prod record; b record; s record;
  stock_needed bigint; cut bigint; used bigint; returned bigint;
  receipt_batch uuid; source_movement uuid; origin_count integer;
  current_day date; global_ok boolean;
BEGIN
  SELECT * INTO ctrl FROM pharmacy_product_controls
   WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id FOR SHARE;
  IF ctrl.product_id IS NULL THEN RETURN NEW; END IF;
  SELECT approved INTO global_ok FROM pharmacy_global_authority WHERE singleton_id=1 FOR SHARE;
  IF NEW.kind IN('SALE','IN') AND (
    NOT ctrl.enabled OR NOT COALESCE(global_ok,false) OR ctrl.legal_class<>'OTC'
    OR ctrl.regulatory_verified_at IS NULL OR ctrl.approved_at IS NULL)
    THEN RAISE EXCEPTION 'PHARMACY_REGULATORY_APPROVAL_MISSING' USING ERRCODE='23514';
  END IF;
  SELECT * INTO prod FROM catalog_products
   WHERE shop_id=NEW.shop_id AND id=NEW.product_id FOR UPDATE;
  IF (NEW.kind IN('SALE','IN') AND NOT prod.active)
    OR NOT prod.track_stock OR prod.unit_code<>'PCS'
    THEN RAISE EXCEPTION 'PHARMACY_PRODUCT_NOT_STOCK_ELIGIBLE' USING ERRCODE='23514';
  END IF;
  IF NEW.kind='SALE' AND NOT EXISTS(
      SELECT 1 FROM pharmacy_operator_approvals a
      JOIN memberships m ON m.shop_id=a.shop_id AND m.user_id=a.user_id
      WHERE a.shop_id=NEW.shop_id AND a.user_id=NEW.actor_user_id
       AND a.active AND m.active AND m.invite_revoked_at IS NULL
       AND m.role IN ('OWNER','CASHIER') FOR SHARE OF a,m)
    THEN RAISE EXCEPTION 'PHARMACY_DISPENSER_NOT_AUTHORIZED' USING ERRCODE='23514';
  END IF;
  current_day=(transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date;
  stock_needed=abs(NEW.delta_pieces);
  IF NEW.kind='SALE' THEN
    IF NEW.delta_pieces>=0 OR NEW.invoice_line_id IS NULL THEN
      RAISE EXCEPTION 'PHARMACY_SALE_IDENTITY_INVALID' USING ERRCODE='23514';
    END IF;
    FOR b IN SELECT id,saleable_pieces,expires_on FROM pharmacy_batches
       WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id
        AND NOT recalled AND expires_on>current_day AND saleable_pieces>0
       ORDER BY expires_on,id FOR UPDATE
    LOOP
      EXIT WHEN stock_needed=0;
      cut=LEAST(stock_needed,b.saleable_pieces);
      UPDATE pharmacy_batches SET saleable_pieces=saleable_pieces-cut
       WHERE shop_id=NEW.shop_id AND id=b.id;
      INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
        kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,b.id,NEW.id,'SALE',cut,-cut,0);
      stock_needed=stock_needed-cut;
    END LOOP;
    IF stock_needed<>0 THEN
      RAISE EXCEPTION 'PHARMACY_FEFO_BATCH_SHORTFALL' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.kind='IN' THEN
    receipt_batch=NULLIF(current_setting('app.pharmacy_receiving_batch',true),'')::uuid;
    IF receipt_batch IS NULL OR NEW.delta_pieces<=0
      THEN RAISE EXCEPTION 'PHARMACY_DOCUMENTED_BATCH_RECEIPT_REQUIRED'
        USING ERRCODE='23514';
    END IF;
    SELECT * INTO b FROM pharmacy_batches
     WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND id=receipt_batch
     FOR UPDATE;
    IF b.id IS NULL OR b.recalled OR b.expires_on<=current_day
       OR b.saleable_pieces<>0 OR b.quarantined_pieces<>0
      THEN RAISE EXCEPTION 'PHARMACY_RECEIPT_BATCH_NOT_SALEABLE'
       USING ERRCODE='23514';
    END IF;
    UPDATE pharmacy_batches SET saleable_pieces=stock_needed
     WHERE shop_id=NEW.shop_id AND id=b.id;
    INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
       kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,b.id,NEW.id,'RECEIVE',stock_needed,stock_needed,0);
  ELSIF NEW.kind IN('VOID','REFUND','RETURN') THEN
    IF NEW.delta_pieces<=0 OR NEW.invoice_line_id IS NULL
      THEN RAISE EXCEPTION 'PHARMACY_RETURN_IDENTITY_INVALID' USING ERRCODE='23514';
    END IF;
    source_movement=NEW.reverses_id;
    IF source_movement IS NULL AND NEW.kind='RETURN' THEN
      SELECT count(DISTINCT m.id),min(m.id) INTO origin_count,source_movement
       FROM stock_movements m
       WHERE m.shop_id=NEW.shop_id AND m.product_id=NEW.product_id
         AND m.invoice_line_id=NEW.invoice_line_id AND m.kind='SALE';
      IF origin_count<>1 THEN
        RAISE EXCEPTION 'PHARMACY_EXACT_ORIGINAL_SALE_REQUIRED' USING ERRCODE='23514';
      END IF;
    END IF;
    IF NOT EXISTS(
      SELECT 1 FROM stock_movements m WHERE m.shop_id=NEW.shop_id AND m.id=source_movement
       AND m.product_id=NEW.product_id AND m.invoice_line_id=NEW.invoice_line_id
       AND m.kind='SALE')
      THEN RAISE EXCEPTION 'PHARMACY_ORIGINAL_SALE_IDENTITY_MISSING' USING ERRCODE='23514';
    END IF;
    FOR s IN SELECT e.id,e.batch_id,e.pieces,pb.expires_on
      FROM pharmacy_batch_events e
       JOIN pharmacy_batches pb ON pb.shop_id=e.shop_id AND pb.id=e.batch_id
      WHERE e.shop_id=NEW.shop_id AND e.stock_movement_id=source_movement
       AND e.kind='SALE'
      ORDER BY pb.expires_on,e.id FOR UPDATE OF e,pb
    LOOP
      EXIT WHEN stock_needed=0;
      SELECT COALESCE(SUM(e.pieces),0) INTO returned
       FROM pharmacy_batch_events e
       WHERE e.shop_id=NEW.shop_id AND e.original_sale_event_id=s.id;
      IF returned>s.pieces THEN
        RAISE EXCEPTION 'PHARMACY_BATCH_RETURN_OVERFLOW' USING ERRCODE='23514';
      END IF;
      used=LEAST(stock_needed,s.pieces-returned);
      IF used<=0 THEN CONTINUE; END IF;
      -- Never automatically return medicines to saleable inventory; a separate
      -- verified, lot-bound inspection authorization is required for release.
      UPDATE pharmacy_batches
        SET quarantined_pieces=quarantined_pieces+used
        WHERE shop_id=NEW.shop_id AND id=s.batch_id;
      INSERT INTO pharmacy_batch_events(shop_id,product_id,batch_id,stock_movement_id,
        original_sale_event_id,kind,pieces,saleable_delta,quarantine_delta)
       VALUES(NEW.shop_id,NEW.product_id,s.batch_id,NEW.id,s.id,
        'QUARANTINE_RETURN',used,0,used);
      stock_needed=stock_needed-used;
    END LOOP;
    IF stock_needed<>0 THEN
      RAISE EXCEPTION 'PHARMACY_RETURN_EXCEEDS_ORIGINAL_BATCH_SALE'
       USING ERRCODE='23514';
    END IF;
  ELSE
    RAISE EXCEPTION 'PHARMACY_BATCH_SOURCE_OPERATION_REQUIRED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy092_apply_canonical_movement() FROM PUBLIC;
DROP TRIGGER IF EXISTS pharmacy092_stock_movement ON stock_movements;
CREATE TRIGGER pharmacy092_stock_movement AFTER INSERT ON stock_movements
 FOR EACH ROW EXECUTE FUNCTION pharmacy092_apply_canonical_movement();

CREATE OR REPLACE FUNCTION pharmacy092_verify_stock_parity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $func$
DECLARE physical bigint; total_batch bigint;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pharmacy_product_controls
     WHERE shop_id=NEW.shop_id AND product_id=NEW.id AND enabled)
    THEN RETURN NEW; END IF;
  SELECT stock_on_hand INTO physical FROM catalog_products
   WHERE shop_id=NEW.shop_id AND id=NEW.id;
  SELECT COALESCE(SUM(saleable_pieces+quarantined_pieces),0)
   INTO total_batch FROM pharmacy_batches
   WHERE shop_id=NEW.shop_id AND product_id=NEW.id;
  IF physical IS DISTINCT FROM total_batch THEN
    RAISE EXCEPTION 'PHARMACY_BATCH_CANONICAL_STOCK_DRIFT' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $func$;
REVOKE ALL ON FUNCTION pharmacy092_verify_stock_parity() FROM PUBLIC;
DROP TRIGGER IF EXISTS pharmacy092_stock_conservation ON catalog_products;
CREATE CONSTRAINT TRIGGER pharmacy092_stock_conservation
 AFTER UPDATE OF stock_on_hand ON catalog_products DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION pharmacy092_verify_stock_parity();
