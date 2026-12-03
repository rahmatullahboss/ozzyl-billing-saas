-- Agent 09-L candidate B: wholesale/tier unit-price evidence.
-- Depends on agent09l_rewards_unreserved.sql. A00 must reserve new version(s).
-- Existing retail checkout, manual bargaining, coupons and shop SaaS plans unchanged.
CREATE TABLE g11_customer_price_rules(
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  rule_kind TEXT NOT NULL CHECK(rule_kind IN ('TIER','WHOLESALE')),
  segment TEXT NOT NULL,
  unit_price_minor BIGINT NOT NULL CHECK(unit_price_minor BETWEEN 0 AND 10000000000),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  changed_by UUID NOT NULL REFERENCES users(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,product_id,rule_kind,segment),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id),
  CONSTRAINT g11_price_segment_kind CHECK (
    (rule_kind='WHOLESALE' AND segment='WHOLESALE') OR
    (rule_kind='TIER' AND segment IN ('SILVER','GOLD','VIP')))
);
CREATE TABLE g11_price_rule_events(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  product_id UUID NOT NULL,
  rule_kind TEXT NOT NULL,
  segment TEXT NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES users(id),
  before_price_minor BIGINT,
  after_price_minor BIGINT NOT NULL CHECK(after_price_minor BETWEEN 0 AND 10000000000),
  before_active BOOLEAN,
  after_active BOOLEAN NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id),
  UNIQUE(shop_id,id)
);
CREATE TABLE g11_invoice_price_snapshots(
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  line_no INT NOT NULL,
  customer_id UUID NOT NULL,
  product_id UUID NOT NULL,
  pricing_mode TEXT NOT NULL CHECK(pricing_mode IN ('TIER','WHOLESALE')),
  customer_tier TEXT NOT NULL CHECK(customer_tier IN ('SILVER','GOLD','VIP')),
  customer_group TEXT NOT NULL CHECK(customer_group IN ('RETAIL','WHOLESALE')),
  list_unit_price_minor BIGINT NOT NULL CHECK(list_unit_price_minor BETWEEN 0 AND 10000000000),
  applied_unit_price_minor BIGINT NOT NULL CHECK(applied_unit_price_minor BETWEEN 0 AND 10000000000),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id),
  FOREIGN KEY(shop_id,invoice_id,line_no) REFERENCES invoice_lines(shop_id,invoice_id,line_no),
  FOREIGN KEY(shop_id,customer_id) REFERENCES customers(shop_id,id),
  FOREIGN KEY(shop_id,product_id) REFERENCES catalog_products(shop_id,id),
  UNIQUE(shop_id,id),
  UNIQUE(shop_id,invoice_id,line_no)
);
DO $rls$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'g11_customer_price_rules','g11_price_rule_events','g11_invoice_price_snapshots'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',tbl);
    EXECUTE format('CREATE POLICY %I ON %I FOR ALL USING (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid) WITH CHECK (shop_id=NULLIF(current_setting(''app.shop_id'',true),'''')::uuid)',
      tbl||'_scope',tbl);
  END LOOP;
END $rls$;
CREATE TRIGGER g11_price_rule_event_immutable
  BEFORE UPDATE OR DELETE ON g11_price_rule_events
  FOR EACH ROW EXECUTE FUNCTION g11_loyalty_immutable();
CREATE TRIGGER g11_invoice_price_snapshot_immutable
  BEFORE UPDATE OR DELETE ON g11_invoice_price_snapshots
  FOR EACH ROW EXECUTE FUNCTION g11_loyalty_immutable();
CREATE FUNCTION g11_invoice_price_evidence_guard() RETURNS trigger LANGUAGE plpgsql AS $proof$
DECLARE line RECORD; inv RECORD; member RECORD;
BEGIN
  SELECT unit_price_minor,product_id INTO line FROM invoice_lines
    WHERE shop_id=NEW.shop_id AND invoice_id=NEW.invoice_id AND line_no=NEW.line_no;
  SELECT customer_id,discount_minor,discount_mode,status INTO inv FROM invoices
    WHERE shop_id=NEW.shop_id AND id=NEW.invoice_id;
  SELECT tier,customer_group INTO member FROM g11_customer_memberships
    WHERE shop_id=NEW.shop_id AND customer_id=NEW.customer_id FOR SHARE;
  IF line.product_id IS DISTINCT FROM NEW.product_id
    OR line.unit_price_minor IS DISTINCT FROM NEW.applied_unit_price_minor
    OR inv.customer_id IS DISTINCT FROM NEW.customer_id OR inv.status<>'POSTED'
    OR inv.discount_minor<>0 OR inv.discount_mode<>'NONE'
    OR member.tier IS DISTINCT FROM NEW.customer_tier
    OR member.customer_group IS DISTINCT FROM NEW.customer_group
    OR (NEW.pricing_mode='WHOLESALE' AND member.customer_group<>'WHOLESALE')
    OR (NEW.pricing_mode='TIER' AND member.customer_group<>'RETAIL') THEN
    RAISE EXCEPTION 'G11_PRICE_SNAPSHOT_INVALID' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $proof$;
REVOKE ALL ON FUNCTION g11_invoice_price_evidence_guard() FROM PUBLIC,ozzyl_app;
CREATE TRIGGER g11_invoice_price_evidence_proof
  BEFORE INSERT ON g11_invoice_price_snapshots
  FOR EACH ROW EXECUTE FUNCTION g11_invoice_price_evidence_guard();

REVOKE ALL ON g11_customer_price_rules,g11_price_rule_events,g11_invoice_price_snapshots
  FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON g11_customer_price_rules TO ozzyl_app;
GRANT UPDATE(unit_price_minor,active,changed_by,changed_at)
  ON g11_customer_price_rules TO ozzyl_app;
GRANT SELECT,INSERT ON g11_price_rule_events,g11_invoice_price_snapshots TO ozzyl_app;
