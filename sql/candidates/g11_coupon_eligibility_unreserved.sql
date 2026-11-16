-- G11 coupon product/category/season sidecar. UNNUMBERED A00 CANDIDATE.
-- DO NOT modify checksum-locked 065, auto-register, or deploy independently.
-- Any scope is DRAFT-only, immutable from first activation onward.
-- Original coupon 065, invoice, payment, discount and reversal history unchanged.
CREATE TABLE g11_coupon_offer_scopes(
  shop_id UUID NOT NULL,
  offer_id UUID NOT NULL,
  scope_mode TEXT NOT NULL CHECK(scope_mode IN ('ALL','PRODUCT','CATEGORY','PRODUCT_OR_CATEGORY')),
  season_code TEXT CHECK(season_code IS NULL OR season_code ~ '^[A-Z0-9_-]{2,32}$'),
  season_starts_at TIMESTAMPTZ,
  season_ends_at TIMESTAMPTZ,
  PRIMARY KEY(shop_id,offer_id),
  FOREIGN KEY(shop_id,offer_id) REFERENCES g11_coupon_offers(shop_id,id),
  CHECK ((season_code IS NULL AND season_starts_at IS NULL AND season_ends_at IS NULL)
     OR (season_code IS NOT NULL AND season_starts_at IS NOT NULL AND
         season_ends_at IS NOT NULL AND season_starts_at<season_ends_at))
);
CREATE TABLE g11_coupon_scope_products(
  shop_id UUID NOT NULL,offer_id UUID NOT NULL,product_id UUID NOT NULL,
  PRIMARY KEY(shop_id,offer_id,product_id),
  FOREIGN KEY(shop_id,offer_id) REFERENCES g11_coupon_offer_scopes(shop_id,offer_id)
    ON DELETE CASCADE,
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id)
);
CREATE TABLE g11_coupon_scope_categories(
  shop_id UUID NOT NULL,offer_id UUID NOT NULL,category_id UUID NOT NULL,
  PRIMARY KEY(shop_id,offer_id,category_id),
  FOREIGN KEY(shop_id,offer_id) REFERENCES g11_coupon_offer_scopes(shop_id,offer_id)
    ON DELETE CASCADE,
  FOREIGN KEY(shop_id,category_id) REFERENCES catalog_categories(shop_id,id)
);
DO $rls$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'g11_coupon_offer_scopes','g11_coupon_scope_products','g11_coupon_scope_categories'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
      tbl||'_scope',tbl);
  END LOOP;
END $rls$;
CREATE FUNCTION g11_coupon_scope_immutable_after_activation()
RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE current_shop UUID;current_offer UUID;
BEGIN
  current_shop=COALESCE(NEW.shop_id,OLD.shop_id);
  current_offer=COALESCE(NEW.offer_id,OLD.offer_id);
  -- Offer row serializes concurrent activation, targeting update and redemption.
  IF NOT EXISTS(SELECT 1 FROM g11_coupon_offers
      WHERE shop_id=current_shop AND id=current_offer
        AND active=FALSE AND ever_activated=FALSE FOR UPDATE) THEN
    RAISE EXCEPTION 'G11_COUPON_SCOPE_FROZEN' USING ERRCODE='23514';
  END IF;
  RETURN COALESCE(NEW,OLD);
END $guard$;
REVOKE ALL ON FUNCTION g11_coupon_scope_immutable_after_activation()
  FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_scope_rule_immutable BEFORE INSERT OR UPDATE OR DELETE
  ON g11_coupon_offer_scopes FOR EACH ROW
  EXECUTE FUNCTION g11_coupon_scope_immutable_after_activation();
CREATE TRIGGER g11_scope_product_immutable BEFORE INSERT OR UPDATE OR DELETE
  ON g11_coupon_scope_products FOR EACH ROW
  EXECUTE FUNCTION g11_coupon_scope_immutable_after_activation();
CREATE TRIGGER g11_scope_category_immutable BEFORE INSERT OR UPDATE OR DELETE
  ON g11_coupon_scope_categories FOR EACH ROW
  EXECUTE FUNCTION g11_coupon_scope_immutable_after_activation();

CREATE FUNCTION g11_coupon_scope_activation_guard()
RETURNS trigger LANGUAGE plpgsql AS $guard$
DECLARE rule RECORD;
BEGIN
  IF NOT OLD.active AND NEW.active THEN
    SELECT scope_mode,season_starts_at,season_ends_at INTO rule
    FROM g11_coupon_offer_scopes WHERE shop_id=NEW.shop_id AND offer_id=NEW.id;
    IF rule.scope_mode='ALL' AND (EXISTS(
        SELECT 1 FROM g11_coupon_scope_products
        WHERE shop_id=NEW.shop_id AND offer_id=NEW.id) OR EXISTS(
        SELECT 1 FROM g11_coupon_scope_categories
        WHERE shop_id=NEW.shop_id AND offer_id=NEW.id))
      OR rule.scope_mode='PRODUCT' AND EXISTS(
        SELECT 1 FROM g11_coupon_scope_categories
        WHERE shop_id=NEW.shop_id AND offer_id=NEW.id)
      OR rule.scope_mode='CATEGORY' AND EXISTS(
        SELECT 1 FROM g11_coupon_scope_products
        WHERE shop_id=NEW.shop_id AND offer_id=NEW.id)
      OR rule.scope_mode='PRODUCT' AND NOT EXISTS(
        SELECT 1 FROM g11_coupon_scope_products
        WHERE shop_id=NEW.shop_id AND offer_id=NEW.id)
      OR rule.scope_mode='CATEGORY' AND NOT EXISTS(
        SELECT 1 FROM g11_coupon_scope_categories
        WHERE shop_id=NEW.shop_id AND offer_id=NEW.id)
      OR rule.scope_mode='PRODUCT_OR_CATEGORY' AND NOT EXISTS(
        SELECT 1 FROM g11_coupon_scope_products
          WHERE shop_id=NEW.shop_id AND offer_id=NEW.id) AND NOT EXISTS(
        SELECT 1 FROM g11_coupon_scope_categories
          WHERE shop_id=NEW.shop_id AND offer_id=NEW.id)
      OR rule.season_starts_at IS NOT NULL AND
        (rule.season_starts_at<NEW.starts_at OR rule.season_ends_at>NEW.ends_at)
    THEN
      RAISE EXCEPTION 'G11_COUPON_SCOPE_NOT_READY' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION g11_coupon_scope_activation_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_coupon_scope_activation BEFORE UPDATE OF active ON g11_coupon_offers
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_scope_activation_guard();

REVOKE ALL ON g11_coupon_offer_scopes,g11_coupon_scope_products,
  g11_coupon_scope_categories FROM PUBLIC,ozzyl_app;
-- Dedicated checkout writer from 065 only; generic app cannot mint scopes.
GRANT SELECT,INSERT,DELETE ON g11_coupon_offer_scopes,
  g11_coupon_scope_products,g11_coupon_scope_categories TO ozzyl_coupon_writer;
-- Independently fail CLOSED if any caller omits the eligible line argument or
-- erroneously disables the feature flag after scoped offers have been activated.
-- Read only the existing immutable invoice evidence in its SAME transaction.
CREATE FUNCTION g11_coupon_scoped_redemption_proof()
RETURNS trigger LANGUAGE plpgsql AS $proof$
DECLARE scope_row RECORD;offer_row RECORD;eligible NUMERIC;subtotal NUMERIC;
  calculated NUMERIC;
BEGIN
  SELECT scope_mode,season_starts_at,season_ends_at INTO scope_row
    FROM g11_coupon_offer_scopes
    WHERE shop_id=NEW.shop_id AND offer_id=NEW.offer_id;
  -- Pre-065 unscoped coupons retain their existing immutable ledger behavior.
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT discount_mode,discount_value,minimum_subtotal_minor,maximum_discount_minor
    INTO offer_row FROM g11_coupon_offers
    WHERE shop_id=NEW.shop_id AND id=NEW.offer_id;
  IF scope_row.season_starts_at IS NOT NULL AND
     (NEW.recorded_at<scope_row.season_starts_at OR
      NEW.recorded_at>=scope_row.season_ends_at) THEN
    RAISE EXCEPTION 'G11_COUPON_SEASON_INELIGIBLE' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(SUM(l.total_minor::numeric),0),
    COALESCE(SUM(CASE WHEN scope_row.scope_mode='ALL'
      OR (scope_row.scope_mode IN ('PRODUCT','PRODUCT_OR_CATEGORY') AND EXISTS(
        SELECT 1 FROM g11_coupon_scope_products sp WHERE sp.shop_id=l.shop_id
          AND sp.offer_id=NEW.offer_id AND sp.product_id=l.product_id))
      OR (scope_row.scope_mode IN ('CATEGORY','PRODUCT_OR_CATEGORY') AND EXISTS(
        SELECT 1 FROM g11_coupon_scope_categories sc WHERE sc.shop_id=l.shop_id
          AND sc.offer_id=NEW.offer_id AND sc.category_id=p.category_id))
      THEN l.total_minor::numeric ELSE 0 END),0)
    INTO subtotal,eligible FROM invoice_lines l
    LEFT JOIN catalog_products p ON p.shop_id=l.shop_id AND p.id=l.product_id
    WHERE l.shop_id=NEW.shop_id AND l.invoice_id=NEW.invoice_id;
  IF subtotal<offer_row.minimum_subtotal_minor OR eligible<=0 THEN
    RAISE EXCEPTION 'G11_COUPON_SCOPED_INELIGIBLE' USING ERRCODE='23514';
  END IF;
  calculated=CASE WHEN offer_row.discount_mode='FIXED_MINOR'
    THEN offer_row.discount_value::numeric
    ELSE floor((eligible*offer_row.discount_value::numeric+5000)/10000) END;
  calculated=LEAST(calculated,eligible,
    COALESCE(offer_row.maximum_discount_minor::numeric,eligible));
  IF NEW.discount_minor::numeric<>calculated THEN
    RAISE EXCEPTION 'G11_COUPON_ELIGIBLE_DISCOUNT_MISMATCH' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $proof$;
REVOKE ALL ON FUNCTION g11_coupon_scoped_redemption_proof() FROM PUBLIC,ozzyl_app;
CREATE CONSTRAINT TRIGGER g11_coupon_scoped_redemption_parity
  AFTER INSERT ON g11_coupon_redemptions DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION g11_coupon_scoped_redemption_proof();

-- Independent release gate MUST verify least-privileged login, app/RLS grants,
-- exact canonical lines -> qualified eligible minor, and unchanged 065 checksum.
