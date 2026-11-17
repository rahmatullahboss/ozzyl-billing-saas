-- MUS-03: optional sealed/loose allocation uses the existing canonical stock.
-- Never adds another physical balance. Backward compatible: no allocation row means legacy behavior.
CREATE TABLE IF NOT EXISTS product_pack_allocations (
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  selling_unit_id UUID NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  base_units_per_sealed_pack BIGINT NOT NULL CHECK(base_units_per_sealed_pack BETWEEN 2 AND 1000000000),
  sealed_pack_count BIGINT NOT NULL CHECK(sealed_pack_count BETWEEN 0 AND 1000000000),
  loose_base_units BIGINT NOT NULL CHECK(loose_base_units BETWEEN 0 AND 1000000000),
  revision BIGINT NOT NULL DEFAULT 1 CHECK(revision BETWEEN 1 AND 9223372036854775806),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(shop_id,product_id),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,product_id,selling_unit_id)
    REFERENCES product_selling_units(shop_id,product_id,id) ON DELETE RESTRICT,
  CHECK(sealed_pack_count*base_units_per_sealed_pack+loose_base_units<=1000000000)
);

CREATE UNIQUE INDEX IF NOT EXISTS mus03_stock_movements_shop_id_unique
  ON stock_movements(shop_id,id);

CREATE TABLE IF NOT EXISTS product_pack_events (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 16 AND 120),
  request_hash TEXT NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
  kind TEXT NOT NULL CHECK(kind IN
    ('OPEN','REPACK','PACKAGING_DAMAGED','DAMAGE_STOCK','EXPIRE','REVERSE')),
  pack_count BIGINT NOT NULL CHECK(pack_count BETWEEN 1 AND 1000000000),
  reason TEXT NOT NULL CHECK(length(btrim(reason)) BETWEEN 8 AND 240),
  before_state JSONB NOT NULL,
  after_state JSONB NOT NULL,
  stock_base_delta BIGINT NOT NULL,
  canonical_movement_id UUID,
  reverses_event_id UUID,
  result_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,idempotency_key),
  UNIQUE(shop_id,reverses_event_id),
  FOREIGN KEY(shop_id,product_id) REFERENCES product_pack_allocations(shop_id,product_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,reverses_event_id) REFERENCES product_pack_events(shop_id,id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(shop_id,canonical_movement_id) REFERENCES stock_movements(shop_id,id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS product_pack_events_product
  ON product_pack_events(shop_id,product_id,created_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS product_pack_sync_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN
    ('AUTO_STOCK_IN','AUTO_STOCK_DEBIT','AUTO_SEALED_LOSS')),
  before_state JSONB NOT NULL,
  after_state JSONB NOT NULL,
  base_stock_delta BIGINT NOT NULL,
  transaction_id BIGINT NOT NULL DEFAULT txid_current(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY(shop_id,product_id) REFERENCES product_pack_allocations(shop_id,product_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS product_pack_sync_events_product
  ON product_pack_sync_events(shop_id,product_id,created_at DESC,id DESC);

-- An enabled physical allocation pins its underlying pack factor and tracked
-- product. Price changes are allowed; conversion/retirement is not.
CREATE OR REPLACE FUNCTION mus03_guard_profile_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $mus03_profile$
BEGIN
  IF (NEW.base_units_per_unit IS DISTINCT FROM OLD.base_units_per_unit OR
      NEW.active IS DISTINCT FROM OLD.active) AND EXISTS(
    SELECT 1 FROM product_pack_allocations a
    WHERE a.shop_id=OLD.shop_id AND a.product_id=OLD.product_id
      AND a.selling_unit_id=OLD.id AND a.enabled
  ) THEN
    RAISE EXCEPTION 'MUS03_ACTIVE_ALLOCATION_PINS_FACTOR' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$mus03_profile$;
REVOKE ALL ON FUNCTION mus03_guard_profile_change() FROM PUBLIC;
DROP TRIGGER IF EXISTS mus03_profile_guard ON product_selling_units;
CREATE TRIGGER mus03_profile_guard BEFORE UPDATE OF base_units_per_unit,active
 ON product_selling_units FOR EACH ROW EXECUTE FUNCTION mus03_guard_profile_change();

CREATE OR REPLACE FUNCTION mus03_guard_tracking_disable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $mus03_track$
BEGIN
  IF OLD.track_stock AND NOT NEW.track_stock AND EXISTS(
      SELECT 1 FROM product_pack_allocations a
       WHERE a.shop_id=OLD.shop_id AND a.product_id=OLD.id AND a.enabled
  ) THEN
    RAISE EXCEPTION 'MUS03_DISABLE_REQUIRES_PACK_SETTLEMENT' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$mus03_track$;
REVOKE ALL ON FUNCTION mus03_guard_tracking_disable() FROM PUBLIC;
DROP TRIGGER IF EXISTS mus03_tracking_guard ON catalog_products;
CREATE TRIGGER mus03_tracking_guard BEFORE UPDATE OF track_stock ON catalog_products
 FOR EACH ROW EXECUTE FUNCTION mus03_guard_tracking_disable();

-- All explicit and automatic changes have one conservation invariant.
CREATE OR REPLACE FUNCTION mus03_validate_allocation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $mus03_guard$
DECLARE physical BIGINT; factor BIGINT; profile_active BOOLEAN;
BEGIN
  IF TG_OP='UPDATE' AND
    (NEW.shop_id<>OLD.shop_id OR NEW.product_id<>OLD.product_id OR
     NEW.selling_unit_id<>OLD.selling_unit_id OR
     NEW.base_units_per_sealed_pack<>OLD.base_units_per_sealed_pack OR
     NEW.created_at<>OLD.created_at) THEN
    RAISE EXCEPTION 'MUS03_ALLOCATION_IDENTITY_IMMUTABLE' USING ERRCODE='23514';
  END IF;
  SELECT stock_on_hand INTO physical FROM catalog_products
    WHERE shop_id=NEW.shop_id AND id=NEW.product_id;
  IF physical IS NULL THEN
    RAISE EXCEPTION 'MUS03_PRODUCT_NOT_FOUND' USING ERRCODE='23514';
  END IF;
  SELECT base_units_per_unit,active INTO factor,profile_active
    FROM product_selling_units
    WHERE shop_id=NEW.shop_id AND product_id=NEW.product_id AND id=NEW.selling_unit_id;
  IF factor IS DISTINCT FROM NEW.base_units_per_sealed_pack THEN
    RAISE EXCEPTION 'MUS03_FACTOR_DRIFT' USING ERRCODE='23514';
  END IF;
  IF TG_OP='INSERT' AND NOT profile_active THEN
    RAISE EXCEPTION 'MUS03_INACTIVE_PROFILE' USING ERRCODE='23514';
  END IF;
  IF NEW.sealed_pack_count*NEW.base_units_per_sealed_pack+NEW.loose_base_units<>physical THEN
    RAISE EXCEPTION 'MUS03_CANONICAL_STOCK_MISMATCH' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$mus03_guard$;
REVOKE ALL ON FUNCTION mus03_validate_allocation() FROM PUBLIC;
DROP TRIGGER IF EXISTS mus03_allocation_guard ON product_pack_allocations;
CREATE TRIGGER mus03_allocation_guard BEFORE INSERT OR UPDATE ON product_pack_allocations
  FOR EACH ROW EXECUTE FUNCTION mus03_validate_allocation();

-- Always fires inside the CURRENT sale, void, handover, return, supplier, cycle
-- count or other canonical stock UPDATE transaction. Zero enabled rows = no-op.
-- It deliberately refuses changes that cannot be represented without double count.
CREATE OR REPLACE FUNCTION mus03_follow_canonical_stock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $mus03_follow$
DECLARE a product_pack_allocations%ROWTYPE;
        delta BIGINT; need BIGINT; opened BIGINT:=0; newsealed BIGINT;
        newloose BIGINT; factor BIGINT; after_state JSONB; before_state JSONB;
        mode TEXT; event_kind TEXT;
BEGIN
  delta:=NEW.stock_on_hand-OLD.stock_on_hand;
  IF delta=0 THEN RETURN NULL; END IF;
  SELECT * INTO a FROM product_pack_allocations
    WHERE shop_id=NEW.shop_id AND product_id=NEW.id AND enabled=true FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  factor:=a.base_units_per_sealed_pack;
  newsealed:=a.sealed_pack_count;
  newloose:=a.loose_base_units;
  mode:=COALESCE(NULLIF(current_setting('app.mus_pack_loss',true),''),'AUTO');
  IF delta>0 THEN
    newloose:=newloose+delta;
    event_kind:='AUTO_STOCK_IN';
  ELSIF mode='SEALED' THEN
    need:=-delta;
    IF need%factor<>0 OR newsealed<need/factor THEN
      RAISE EXCEPTION 'MUS03_SEALED_LOSS_INCOMPATIBLE' USING ERRCODE='23514';
    END IF;
    newsealed:=newsealed-need/factor;
    event_kind:='AUTO_SEALED_LOSS';
  ELSE
    need:=-delta;
    IF newloose<need THEN
      opened:=(need-newloose+factor-1)/factor;
      IF newsealed<opened THEN
        RAISE EXCEPTION 'MUS03_PACK_STOCK_EXHAUSTED' USING ERRCODE='23514';
      END IF;
      newsealed:=newsealed-opened;
      newloose:=newloose+opened*factor;
    END IF;
    newloose:=newloose-need;
    event_kind:='AUTO_STOCK_DEBIT';
  END IF;
  before_state:=jsonb_build_object(
    'physicalBaseUnits',OLD.stock_on_hand::text,'reservedBaseUnits',OLD.reserved_pieces::text,
    'sealedPackCount',a.sealed_pack_count::text,'looseBaseUnits',a.loose_base_units::text,
    'baseUnitsPerSealedPack',factor::text);
  IF newsealed*factor+newloose<>NEW.stock_on_hand OR newloose<0 OR newsealed<0
     OR NEW.reserved_pieces>NEW.stock_on_hand THEN
    RAISE EXCEPTION 'MUS03_CANONICAL_CONSERVATION_FAILED' USING ERRCODE='23514';
  END IF;
  UPDATE product_pack_allocations SET sealed_pack_count=newsealed,
    loose_base_units=newloose,revision=revision+1,updated_at=now()
    WHERE shop_id=a.shop_id AND product_id=a.product_id;
  after_state:=jsonb_build_object(
    'physicalBaseUnits',NEW.stock_on_hand::text,'reservedBaseUnits',NEW.reserved_pieces::text,
    'sealedPackCount',newsealed::text,'looseBaseUnits',newloose::text,
    'baseUnitsPerSealedPack',factor::text);
  INSERT INTO product_pack_sync_events
    (shop_id,product_id,kind,before_state,after_state,base_stock_delta)
    VALUES(NEW.shop_id,NEW.id,event_kind,before_state,after_state,delta);
  RETURN NULL;
END
$mus03_follow$;
REVOKE ALL ON FUNCTION mus03_follow_canonical_stock() FROM PUBLIC;
DROP TRIGGER IF EXISTS mus03_follow_stock ON catalog_products;
CREATE TRIGGER mus03_follow_stock AFTER UPDATE OF stock_on_hand ON catalog_products
  FOR EACH ROW WHEN(OLD.stock_on_hand IS DISTINCT FROM NEW.stock_on_hand)
  EXECUTE FUNCTION mus03_follow_canonical_stock();

CREATE OR REPLACE FUNCTION mus03_reject_pack_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $mus03_immut$
BEGIN
  RAISE EXCEPTION 'MUS03_PACK_EVENT_IMMUTABLE' USING ERRCODE='23514';
END
$mus03_immut$;
DROP TRIGGER IF EXISTS mus03_events_immutable ON product_pack_events;
CREATE TRIGGER mus03_events_immutable BEFORE UPDATE OR DELETE ON product_pack_events
  FOR EACH ROW EXECUTE FUNCTION mus03_reject_pack_event_mutation();
DROP TRIGGER IF EXISTS mus03_sync_immutable ON product_pack_sync_events;
CREATE TRIGGER mus03_sync_immutable BEFORE UPDATE OR DELETE ON product_pack_sync_events
  FOR EACH ROW EXECUTE FUNCTION mus03_reject_pack_event_mutation();

ALTER TABLE product_pack_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_pack_allocations FORCE ROW LEVEL SECURITY;
CREATE POLICY mus03_allocation_tenant ON product_pack_allocations FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE product_pack_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_pack_events FORCE ROW LEVEL SECURITY;
CREATE POLICY mus03_event_tenant ON product_pack_events FOR ALL
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE product_pack_sync_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_pack_sync_events FORCE ROW LEVEL SECURITY;
CREATE POLICY mus03_sync_tenant ON product_pack_sync_events FOR SELECT
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

REVOKE ALL ON product_pack_allocations,product_pack_events,product_pack_sync_events
 FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON product_pack_allocations TO ozzyl_app;
GRANT UPDATE(sealed_pack_count,loose_base_units,revision,updated_at,enabled)
 ON product_pack_allocations TO ozzyl_app;
GRANT SELECT,INSERT ON product_pack_events TO ozzyl_app;
GRANT SELECT ON product_pack_sync_events TO ozzyl_app;
-- No direct DELETE, no direct auto-event INSERT; automatic stock updates run
-- inside a restricted SECURITY DEFINER trigger with invariant enforcement.
