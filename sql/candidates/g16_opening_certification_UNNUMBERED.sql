-- STOCK-01 isolated PostgreSQL 18 candidate. A00 must assign global migration
-- lineage, independently review privileges, and approve. NOT in manifest.
-- Never run on production or activate G16 through this candidate.
CREATE TABLE public.g16_opening_counts (
  shop_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  authority_epoch bigint NOT NULL CHECK(authority_epoch>0),
  product_id uuid NOT NULL,
  location_id uuid NOT NULL,
  location_kind text NOT NULL CHECK(location_kind IN ('SALEABLE','WAREHOUSE','QUARANTINE')),
  counted_base bigint NOT NULL CHECK(counted_base BETWEEN 0 AND 1000000000),
  legacy_physical_base bigint NOT NULL CHECK(legacy_physical_base BETWEEN 0 AND 1000000000),
  legacy_reserved_base bigint NOT NULL CHECK(legacy_reserved_base BETWEEN 0 AND legacy_physical_base),
  source_ledger_digest text NOT NULL CHECK(source_ledger_digest ~ '^[a-f0-9]{64}$'),
  photo_evidence_digest text NOT NULL CHECK(photo_evidence_digest ~ '^[a-f0-9]{64}$'),
  primary_actor_user_id uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,id),
  UNIQUE(shop_id,id,primary_actor_user_id),
  UNIQUE(shop_id,authority_epoch,product_id,location_id),
  FOREIGN KEY(shop_id,product_id) REFERENCES public.catalog_products(shop_id,id),
  FOREIGN KEY(shop_id,location_id) REFERENCES public.inventory_locations(shop_id,id),
  FOREIGN KEY(shop_id,primary_actor_user_id) REFERENCES public.memberships(shop_id,user_id)
);
CREATE INDEX g16_opening_counts_by_sku ON public.g16_opening_counts(shop_id,authority_epoch,product_id);
CREATE TABLE public.g16_opening_witnesses (
  shop_id uuid NOT NULL,
  count_id uuid NOT NULL,
  primary_actor_user_id uuid NOT NULL,
  witness_actor_user_id uuid NOT NULL,
  counted_base bigint NOT NULL CHECK(counted_base BETWEEN 0 AND 1000000000),
  evidence_digest text NOT NULL CHECK(evidence_digest ~ '^[a-f0-9]{64}$'),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(shop_id,count_id),
  FOREIGN KEY(shop_id,count_id,primary_actor_user_id)
    REFERENCES public.g16_opening_counts(shop_id,id,primary_actor_user_id),
  FOREIGN KEY(shop_id,witness_actor_user_id)
    REFERENCES public.memberships(shop_id,user_id),
  CHECK(witness_actor_user_id<>primary_actor_user_id)
);
ALTER TABLE public.g16_opening_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_opening_counts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.g16_opening_witnesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.g16_opening_witnesses FORCE ROW LEVEL SECURITY;
CREATE POLICY g16_opening_count_tenant ON public.g16_opening_counts
  FOR ALL USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
CREATE POLICY g16_opening_witness_tenant ON public.g16_opening_witnesses
  FOR ALL USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON public.g16_opening_counts,public.g16_opening_witnesses FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON public.g16_opening_counts,public.g16_opening_witnesses TO ozzyl_g16_executor;
-- Original source remains authoritative; this is SELECT only and RLS scoped.
GRANT SELECT ON public.stock_movements TO ozzyl_g16_executor;
-- Narrow membership/grant recheck with row locks held to transaction commit.
-- Only the independently provisioned G16 executor can invoke it.
CREATE FUNCTION public.g16_assert_opening_participant(
  p_shop uuid,p_user uuid,p_location uuid,p_owner_only boolean
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
  SET search_path=pg_catalog,public AS $opening_actor$
DECLARE v_role text; v_branch uuid;
BEGIN
  IF NOT pg_has_role(session_user,'ozzyl_g16_executor','USAGE')
     OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
  THEN RAISE EXCEPTION 'G16_OPENING_EXECUTOR_DENIED' USING ERRCODE='42501'; END IF;
  SELECT m.role INTO v_role FROM public.memberships m
  WHERE m.shop_id=p_shop AND m.user_id=p_user AND m.active=true
    AND m.invite_revoked_at IS NULL AND m.role IN ('OWNER','CASHIER') FOR SHARE;
  IF NOT FOUND OR (p_owner_only AND v_role<>'OWNER')
  THEN RAISE EXCEPTION 'G16_OPENING_MEMBER_REVOKED' USING ERRCODE='42501'; END IF;
  SELECT l.branch_id INTO v_branch FROM public.inventory_locations l
  WHERE l.shop_id=p_shop AND l.id=p_location AND l.active=true FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_OPENING_LOCATION_REVOKED' USING ERRCODE='42501'; END IF;
  IF v_branch IS NOT NULL THEN
    PERFORM 1 FROM public.branches b
      WHERE b.shop_id=p_shop AND b.id=v_branch AND b.active=true FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_OPENING_BRANCH_REVOKED' USING ERRCODE='42501'; END IF;
  END IF;
  IF v_role='CASHIER' THEN
    IF v_branch IS NULL THEN
      RAISE EXCEPTION 'G16_OPENING_SHARED_WAREHOUSE_DENIED' USING ERRCODE='42501';
    END IF;
    PERFORM 1 FROM public.branch_memberships bm
    WHERE bm.shop_id=p_shop AND bm.branch_id=v_branch AND bm.user_id=p_user
      AND bm.active=true AND bm.revoked_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'G16_OPENING_BRANCH_GRANT_REVOKED' USING ERRCODE='42501'; END IF;
  END IF;
  RETURN true;
END $opening_actor$;
REVOKE ALL ON FUNCTION public.g16_assert_opening_participant(uuid,uuid,uuid,boolean)
  FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.g16_assert_opening_participant(uuid,uuid,uuid,boolean)
  TO ozzyl_g16_executor;
-- No UPDATE/DELETE grant or correction path: a fresh epoch/new count is required.
