-- Agent05 G07 REVIEW CANDIDATE, deliberately UNNUMBERED and UNREGISTERED.
-- DO NOT add to migration manifest/apply to production. A00 must reserve a
-- unique forward-only filename after Dealer/Consent coordination.
-- Tested only on isolated disposable PostgreSQL 18 QA database.
ALTER TABLE catalog_products
  ADD COLUMN stock_revision BIGINT NOT NULL DEFAULT 0
  CONSTRAINT catalog_stock_revision_valid CHECK(stock_revision BETWEEN 0 AND 9223372036854775806);

CREATE FUNCTION agent05_increment_stock_revision()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.stock_on_hand IS DISTINCT FROM NEW.stock_on_hand)
     OR (OLD.reserved_pieces IS DISTINCT FROM NEW.reserved_pieces)
     OR (OLD.track_stock IS DISTINCT FROM NEW.track_stock) THEN
    IF OLD.stock_revision >= 9223372036854775806 THEN
      RAISE EXCEPTION 'stock revision overflow' USING ERRCODE='22003';
    END IF;
    NEW.stock_revision := OLD.stock_revision + 1;
  ELSE
    NEW.stock_revision := OLD.stock_revision;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER agent05_catalog_stock_revision_trg
BEFORE UPDATE ON catalog_products
FOR EACH ROW EXECUTE FUNCTION agent05_increment_stock_revision();

CREATE TABLE inventory_cycle_counts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id),
  product_id UUID NOT NULL,
  counted_by UUID NOT NULL REFERENCES users(id),
  unit_code TEXT NOT NULL CHECK(unit_code IN ('PCS','KG','G','L','ML','M','CM')),
  observed_stock_revision BIGINT NOT NULL CHECK(observed_stock_revision>=0),
  observed_base_units BIGINT NOT NULL CHECK(observed_base_units BETWEEN 0 AND 1000000000),
  observed_reserved_base_units BIGINT NOT NULL CHECK(observed_reserved_base_units BETWEEN 0 AND 1000000000),
  counted_base_units BIGINT NOT NULL CHECK(counted_base_units BETWEEN 0 AND 1000000000),
  variance_base_units BIGINT NOT NULL CHECK(variance_base_units BETWEEN -1000000000 AND 1000000000),
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED')),
  resolved_by UUID REFERENCES users(id),
  resolved_at TIMESTAMPTZ,
  stock_movement_id UUID REFERENCES stock_movements(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT inventory_cycle_count_product_fk FOREIGN KEY(shop_id,product_id)
    REFERENCES catalog_products(shop_id,id),
  CONSTRAINT inventory_cycle_count_variance CHECK(variance_base_units=counted_base_units-observed_base_units),
  CONSTRAINT inventory_cycle_count_reservation CHECK(counted_base_units>=observed_reserved_base_units),
  CONSTRAINT inventory_cycle_count_reason CHECK(variance_base_units=0 OR length(btrim(reason)) BETWEEN 5 AND 300),
  CONSTRAINT inventory_cycle_count_resolution CHECK(
    (status='PENDING' AND resolved_by IS NULL AND resolved_at IS NULL AND stock_movement_id IS NULL)
    OR (status='REJECTED' AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND stock_movement_id IS NULL)
    OR (status='APPROVED' AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL
        AND ((variance_base_units=0 AND stock_movement_id IS NULL)
          OR (variance_base_units<>0 AND stock_movement_id IS NOT NULL)))
  )
);
-- Prevent a count record from attaching another shop's stock movement.
CREATE UNIQUE INDEX agent05_stock_movement_shop_identity ON stock_movements(shop_id,id);
ALTER TABLE inventory_cycle_counts ADD CONSTRAINT inventory_cycle_count_movement_scope_fk
  FOREIGN KEY(shop_id,stock_movement_id) REFERENCES stock_movements(shop_id,id);

-- The app role can only resolve a count once. A second direct writer must not
-- reset APPROVED/REJECTED back to PENDING to replay stock movement.
CREATE FUNCTION agent05_guard_count_resolution()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE movement RECORD;
BEGIN
  IF OLD.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Cycle Count is already final' USING ERRCODE='23514';
  END IF;
  IF NEW.status NOT IN ('APPROVED','REJECTED') THEN
    RAISE EXCEPTION 'Cycle Count resolution must be terminal' USING ERRCODE='23514';
  END IF;
  IF ROW(OLD.shop_id,OLD.product_id,OLD.counted_by,OLD.unit_code,
         OLD.observed_stock_revision,OLD.observed_base_units,
         OLD.observed_reserved_base_units,OLD.counted_base_units,
         OLD.variance_base_units,OLD.reason,OLD.created_at)
     IS DISTINCT FROM
     ROW(NEW.shop_id,NEW.product_id,NEW.counted_by,NEW.unit_code,
         NEW.observed_stock_revision,NEW.observed_base_units,
         NEW.observed_reserved_base_units,NEW.counted_base_units,
         NEW.variance_base_units,NEW.reason,NEW.created_at) THEN
    RAISE EXCEPTION 'Cycle Count evidence is immutable' USING ERRCODE='23514';
  END IF;
  IF NEW.status='APPROVED' AND NEW.variance_base_units<>0 THEN
    SELECT shop_id,product_id,kind,delta_pieces,before_pieces,after_pieces
      INTO movement FROM stock_movements WHERE shop_id=NEW.shop_id AND id=NEW.stock_movement_id;
    IF NOT FOUND OR movement.product_id<>NEW.product_id OR movement.kind<>'CORRECTION'
       OR movement.delta_pieces<>NEW.variance_base_units
       OR movement.before_pieces<>NEW.observed_base_units
       OR movement.after_pieces<>NEW.counted_base_units THEN
      RAISE EXCEPTION 'Cycle Count movement does not match immutable evidence' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER agent05_count_one_way_resolution_trg
BEFORE UPDATE ON inventory_cycle_counts
FOR EACH ROW EXECUTE FUNCTION agent05_guard_count_resolution();

CREATE INDEX inventory_cycle_counts_shop_created ON inventory_cycle_counts(shop_id,created_at DESC,id DESC);
CREATE INDEX inventory_cycle_counts_pending ON inventory_cycle_counts(shop_id,product_id,created_at)
  WHERE status='PENDING';
-- Product-specific seek pagination avoids losing counts behind 100 other shop records.
CREATE INDEX agent05_cycle_counts_product_history ON inventory_cycle_counts
  (shop_id,product_id,created_at DESC,id DESC);

ALTER TABLE inventory_cycle_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_cycle_counts FORCE ROW LEVEL SECURITY;
CREATE POLICY inventory_cycle_counts_shop_scope ON inventory_cycle_counts
  FOR ALL USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

-- Existing stock_movements remains append-only, its CORRECTION kind records
-- approved count adjustments. Never revise a historical movement.
GRANT SELECT,INSERT ON inventory_cycle_counts TO ozzyl_app;
GRANT UPDATE(status,resolved_by,resolved_at,stock_movement_id) ON inventory_cycle_counts TO ozzyl_app;
REVOKE DELETE ON inventory_cycle_counts FROM ozzyl_app;
COMMENT ON TABLE inventory_cycle_counts IS
  'Agent05 unnumbered G07 proposal: physical count evidence, owner resolution, never a POS invoice or a financial settlement.';
