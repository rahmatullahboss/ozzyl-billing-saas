-- AGENT 14 B1 SOURCE-ONLY CANDIDATE. NOT IN MIGRATION MANIFEST.
-- A00 must reserve a collision-free forward-only migration number.
-- DO NOT APPLY ON PRODUCTION OR CONNECT ROUTES YET.
-- Scope: read-only branch directory and per-cashier branch access.
-- No inventory, invoice attribution or transfer mutation in B1.

CREATE TABLE public.branches (
  shop_id UUID NOT NULL REFERENCES public.shops(id),
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id,id)
);
CREATE TABLE public.branch_memberships (
  shop_id UUID NOT NULL,
  branch_id UUID NOT NULL,
  user_id UUID NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  grant_revision BIGINT NOT NULL DEFAULT 1 CHECK(grant_revision > 0),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id,branch_id,user_id),
  FOREIGN KEY (shop_id,branch_id) REFERENCES public.branches(shop_id,id),
  FOREIGN KEY (shop_id,user_id) REFERENCES public.memberships(shop_id,user_id)
);
CREATE INDEX branch_memberships_user_lookup
  ON public.branch_memberships(shop_id,user_id,active,branch_id);

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branches FORCE ROW LEVEL SECURITY;
CREATE POLICY branches_shop_scope ON public.branches
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
ALTER TABLE public.branch_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.branch_memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY branch_memberships_shop_scope ON public.branch_memberships
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
  WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

-- Explicit read-only privilege. Owner grants must use a separately reviewed
-- authenticated writer; no generic POS SQL inserts/updates/deletes grants.
REVOKE ALL ON public.branches,public.branch_memberships FROM PUBLIC;
REVOKE ALL ON public.branches,public.branch_memberships FROM ozzyl_app;
GRANT SELECT ON public.branches,public.branch_memberships TO ozzyl_app;
DO $grant_read_only$
BEGIN
  IF has_table_privilege('ozzyl_app','public.branches','INSERT')
    OR has_table_privilege('ozzyl_app','public.branches','UPDATE')
    OR has_table_privilege('ozzyl_app','public.branches','DELETE')
    OR has_table_privilege('ozzyl_app','public.branch_memberships','INSERT')
    OR has_table_privilege('ozzyl_app','public.branch_memberships','UPDATE')
    OR has_table_privilege('ozzyl_app','public.branch_memberships','DELETE')
  THEN
    RAISE EXCEPTION 'G16_GENERIC_APP_BRANCH_WRITER_FORBIDDEN' USING ERRCODE='42501';
  END IF;
END $grant_read_only$;
