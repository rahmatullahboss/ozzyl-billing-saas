-- QA-only proposal. Move original authorization helpers off the database superuser.
-- Preserve existing callers, SECURITY DEFINER contracts and transaction-duration row locks.
-- The lock anchors follow installed migration 064; their only possible value is zero.
DO $role$
DECLARE r record;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_g16_authority_reader') THEN
  CREATE ROLE ozzyl_g16_authority_reader NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
 END IF;
 SELECT * INTO r FROM pg_roles WHERE rolname='ozzyl_g16_authority_reader';
 IF r.rolcanlogin OR r.rolinherit OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
 OR EXISTS(SELECT 1 FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid)
 OR has_schema_privilege(r.oid,'public','CREATE')
 THEN RAISE EXCEPTION 'G16_AUTHORITY_READER_UNSAFE' USING ERRCODE='42501'; END IF;
END $role$;

ALTER TABLE public.sessions ADD COLUMN g16_auth_lock_anchor smallint NOT NULL DEFAULT 0 CHECK(g16_auth_lock_anchor=0);
ALTER TABLE public.shops ADD COLUMN g16_auth_lock_anchor smallint NOT NULL DEFAULT 0 CHECK(g16_auth_lock_anchor=0);
ALTER TABLE public.branches ADD COLUMN g16_auth_lock_anchor smallint NOT NULL DEFAULT 0 CHECK(g16_auth_lock_anchor=0);
ALTER TABLE public.branch_memberships ADD COLUMN g16_auth_lock_anchor smallint NOT NULL DEFAULT 0 CHECK(g16_auth_lock_anchor=0);
ALTER TABLE public.inventory_locations ADD COLUMN g16_auth_lock_anchor smallint NOT NULL DEFAULT 0 CHECK(g16_auth_lock_anchor=0);

GRANT USAGE ON SCHEMA public TO ozzyl_g16_authority_reader;
GRANT SELECT(token_hash,user_id,expires_at), UPDATE(g16_auth_lock_anchor) ON public.sessions TO ozzyl_g16_authority_reader;
GRANT SELECT(id,subscription_mode,subscription_disabled_at,active_until), UPDATE(g16_auth_lock_anchor) ON public.shops TO ozzyl_g16_authority_reader;
GRANT SELECT(shop_id,user_id,role,active,invite_revoked_at), UPDATE(auth_lock_anchor) ON public.memberships TO ozzyl_g16_authority_reader;
GRANT SELECT(shop_id,id,active), UPDATE(g16_auth_lock_anchor) ON public.branches TO ozzyl_g16_authority_reader;
GRANT SELECT(shop_id,branch_id,user_id,active,revoked_at), UPDATE(g16_auth_lock_anchor) ON public.branch_memberships TO ozzyl_g16_authority_reader;
GRANT SELECT(shop_id,id,branch_id,active), UPDATE(g16_auth_lock_anchor) ON public.inventory_locations TO ozzyl_g16_authority_reader;

-- The helper itself verifies the current role, not merely the caller's text.
-- Original authenticated mutation commands still separately verify the session.
CREATE OR REPLACE FUNCTION public.g16_lock_active_branch(p_shop uuid,p_branch uuid,p_user uuid,p_role text)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $branch$
BEGIN
 IF NOT (session_user='ozzyl_app' OR pg_has_role(session_user,'ozzyl_g16_executor','USAGE'))
 OR p_shop IS NULL OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid
 THEN RAISE EXCEPTION 'G16_EXECUTOR_CONTEXT_DENIED' USING ERRCODE='42501'; END IF;
 IF p_role IS NULL OR p_role NOT IN ('OWNER','CASHIER')
 THEN RAISE EXCEPTION 'G16_ROLE_REJECTED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.memberships m WHERE m.shop_id=p_shop AND m.user_id=p_user
  AND m.role=p_role AND m.active=true AND m.invite_revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_MEMBERSHIP_REVOKED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.branches WHERE shop_id=p_shop AND id=p_branch AND active=true FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'G16_BRANCH_INACTIVE' USING ERRCODE='42501'; END IF;
 IF p_role='CASHIER' THEN
  PERFORM 1 FROM public.branch_memberships
   WHERE shop_id=p_shop AND branch_id=p_branch AND user_id=p_user AND active=true AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'G16_BRANCH_GRANT_REQUIRED' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN true;
END $branch$;
ALTER FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean) OWNER TO ozzyl_g16_authority_reader;
ALTER FUNCTION public.g16_assert_target_cashier(uuid,uuid) OWNER TO ozzyl_g16_authority_reader;
ALTER FUNCTION public.g16_assert_opening_participant(uuid,uuid,uuid,boolean) OWNER TO ozzyl_g16_authority_reader;
ALTER FUNCTION public.g16_lock_active_branch(uuid,uuid,uuid,text) OWNER TO ozzyl_g16_authority_reader;

-- Fail closed if a preexisting reader has any excessive relation privilege.
DO $acl$
DECLARE r record; expected text[]; actual text[];
BEGIN
 FOR r IN SELECT c.oid,c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
 LOOP
  IF has_table_privilege('ozzyl_g16_authority_reader',r.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
    OR has_any_column_privilege('ozzyl_g16_authority_reader',r.oid,'INSERT,REFERENCES')
  THEN RAISE EXCEPTION 'G16_AUTHORITY_READER_RELATION_ACL_UNSAFE %',r.relname USING ERRCODE='42501'; END IF;
  expected:=CASE r.relname
   WHEN 'sessions' THEN ARRAY['expires_at','token_hash','user_id']
   WHEN 'shops' THEN ARRAY['active_until','id','subscription_disabled_at','subscription_mode']
   WHEN 'memberships' THEN ARRAY['active','invite_revoked_at','role','shop_id','user_id']
   WHEN 'branches' THEN ARRAY['active','id','shop_id']
   WHEN 'branch_memberships' THEN ARRAY['active','branch_id','revoked_at','shop_id','user_id']
   WHEN 'inventory_locations' THEN ARRAY['active','branch_id','id','shop_id']
   ELSE ARRAY[]::text[] END;
  SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname),ARRAY[]::text[]) INTO actual
   FROM pg_attribute a WHERE a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped
   AND has_column_privilege('ozzyl_g16_authority_reader',r.oid,a.attnum,'SELECT');
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'G16_AUTHORITY_READER_SELECT_ACL_UNSAFE %',r.relname USING ERRCODE='42501'; END IF;
  expected:=CASE WHEN r.relname='memberships' THEN ARRAY['auth_lock_anchor']
   WHEN r.relname IN ('sessions','shops','branches','branch_memberships','inventory_locations') THEN ARRAY['g16_auth_lock_anchor']
   ELSE ARRAY[]::text[] END;
  SELECT coalesce(array_agg(a.attname::text ORDER BY a.attname),ARRAY[]::text[]) INTO actual
   FROM pg_attribute a WHERE a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped
   AND has_column_privilege('ozzyl_g16_authority_reader',r.oid,a.attnum,'UPDATE');
  IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'G16_AUTHORITY_READER_UPDATE_ACL_UNSAFE %',r.relname USING ERRCODE='42501'; END IF;
 END LOOP;
END $acl$;
