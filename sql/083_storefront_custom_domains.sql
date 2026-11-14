-- 083 (A00-reserved, NOT YET APPLIED): verified custom domains.
-- This SQL identity is provisional. If A00 finds an applied 083 checksum,
-- STOP and issue a separately numbered forward-only containment migration.
ALTER TABLE public.shops ADD COLUMN storefront_active_hostname TEXT UNIQUE;

CREATE TABLE public.storefront_custom_domains (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id UUID NOT NULL UNIQUE REFERENCES public.shops(id),
 hostname TEXT NOT NULL UNIQUE CHECK (hostname=lower(hostname) AND
   hostname ~ '^[a-z0-9][a-z0-9.-]{4,251}[a-z0-9]$' AND hostname NOT LIKE '%.ozzyl.com'),
 verification_token TEXT NOT NULL CHECK (verification_token ~ '^[a-f0-9]{64}$'),
 status TEXT NOT NULL DEFAULT 'PENDING'
   CHECK(status IN ('PENDING','DNS_VERIFIED','PROVISIONING','RECONCILE_REQUIRED','ACTIVE','DISABLED')),
 cloudflare_hostname_id TEXT UNIQUE CHECK(cloudflare_hostname_id IS NULL OR length(cloudflare_hostname_id)<=150),
 ssl_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (ssl_status IN ('PENDING','ACTIVE','FAILED')),
 verified_at TIMESTAMPTZ,
 activated_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(shop_id,id),
 CONSTRAINT active_has_edge_registration CHECK (status<>'ACTIVE' OR
   (ssl_status='ACTIVE' AND cloudflare_hostname_id IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX storefront_custom_domains_shop_state
 ON public.storefront_custom_domains(shop_id,status);
ALTER TABLE public.storefront_custom_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.storefront_custom_domains FORCE ROW LEVEL SECURITY;
CREATE POLICY storefront_domains_tenant ON public.storefront_custom_domains FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);

-- A normal app connection may read the requesting tenant's domain state,
-- but must NEVER forge hostname publication or DNS/Cloudflare evidence.
REVOKE ALL ON public.storefront_custom_domains FROM PUBLIC,ozzyl_app;
GRANT SELECT ON public.storefront_custom_domains TO ozzyl_app;
REVOKE UPDATE(storefront_active_hostname) ON public.shops FROM PUBLIC,ozzyl_app;

-- No password, LOGIN, ownership, BYPASSRLS or CREATEROLE in this migration.
-- A00 provisions an independent runtime LOGIN and grants only this group
-- after independent verification of effective role attributes.
DO $role$
DECLARE r record;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='ozzyl_domain_control_writer') THEN
   CREATE ROLE ozzyl_domain_control_writer NOLOGIN NOINHERIT NOSUPERUSER
     NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 END IF;
 SELECT rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls
 INTO r FROM pg_roles WHERE rolname='ozzyl_domain_control_writer';
 IF r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole
    OR r.rolreplication OR r.rolbypassrls
    OR pg_has_role('ozzyl_app','ozzyl_domain_control_writer','MEMBER')
 THEN RAISE EXCEPTION '083_UNSAFE_DOMAIN_WRITER_ROLE' USING ERRCODE='42501'; END IF;
END $role$;
-- Strict command-only authority: the dedicated runtime LOGIN may execute
-- authenticated routines, never mutate or read globally scoped domain tables
-- directly. Current and future compromised writer credentials must not publish
-- another tenant's hostname merely by spoofing app.shop_id.
GRANT USAGE ON SCHEMA public TO ozzyl_domain_control_writer;
REVOKE ALL ON public.shops,public.storefront_custom_domains,public.audit_events
 FROM ozzyl_domain_control_writer;
REVOKE UPDATE(storefront_active_hostname) ON public.shops
 FROM ozzyl_domain_control_writer;
REVOKE INSERT(shop_id,hostname,verification_token,status,cloudflare_hostname_id,
 ssl_status,verified_at,activated_at) ON public.storefront_custom_domains
 FROM ozzyl_domain_control_writer;
REVOKE UPDATE(hostname,verification_token,status,cloudflare_hostname_id,ssl_status,
 verified_at,activated_at,updated_at) ON public.storefront_custom_domains
 FROM ozzyl_domain_control_writer;

-- A SECURITY DEFINER *authorization check only*: the separately authenticated
-- writer must prove the exact current HttpOnly-session digest and active Owner
-- membership/subscription in the SAME transaction as each domain mutation.
-- FOR SHARE locks session, user, membership and subscription until COMMIT,
-- serializing logout, staff revocation and subscription changes.
CREATE FUNCTION public.domain_control_assert_owner(
 p_shop UUID,p_actor UUID,p_session_digest TEXT
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,public AS $auth$
DECLARE permitted BOOLEAN;
BEGIN
 IF session_user='ozzyl_app'
   OR NOT pg_has_role(session_user,'ozzyl_domain_control_writer','USAGE')
   OR length(p_session_digest)<>64
   OR p_session_digest !~ '^[a-f0-9]{64}$'
 THEN RAISE EXCEPTION 'DOMAIN_CONTROL_WRITER_UNAUTHORIZED' USING ERRCODE='42501'; END IF;
 SELECT true INTO permitted FROM public.sessions s
 JOIN public.users u ON u.id=s.user_id
 JOIN public.memberships m ON m.user_id=u.id AND m.shop_id=p_shop
 JOIN public.shops sh ON sh.id=m.shop_id
 WHERE s.token_hash=p_session_digest AND s.user_id=p_actor
   AND s.expires_at>clock_timestamp() AND u.email_verified_at IS NOT NULL
   AND m.active=true AND m.role='OWNER' AND m.invite_revoked_at IS NULL
   AND sh.subscription_disabled_at IS NULL
   AND (sh.subscription_mode='ONGOING' OR sh.active_until>clock_timestamp())
 FOR SHARE OF s,u,m,sh;
 IF permitted IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'DOMAIN_OWNER_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;
END $auth$;
REVOKE ALL ON FUNCTION public.domain_control_assert_owner(UUID,UUID,TEXT)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.domain_control_assert_owner(UUID,UUID,TEXT)
 TO ozzyl_domain_control_writer;

-- A locked, capability-style command API is the ONLY state-changing authority.
-- Every invocation independently validates a real current Owner session and
-- locks its membership/subscription until COMMIT. No caller-settable GUC is
-- accepted as authentication; there is no arbitrary SQL or role-setting input.
-- The function owner alone has underlying table authority; every row is
-- selected and mutated with the exact p_shop predicate.
CREATE FUNCTION public.domain_control_command(
 p_shop UUID,p_actor UUID,p_session_digest TEXT,p_action TEXT,p_data JSONB
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
 SET search_path=pg_catalog,public AS $command$
DECLARE
 d public.storefront_custom_domains%ROWTYPE;
 previous public.storefront_custom_domains%ROWTYPE;
 host TEXT:=p_data->>'hostname';
 token TEXT:=p_data->>'token';
 edge TEXT:=p_data->>'edgeId';
 live BOOLEAN:=COALESCE((p_data->>'live')::BOOLEAN,FALSE);
 ssl_active BOOLEAN:=COALESCE((p_data->>'sslActive')::BOOLEAN,FALSE);
BEGIN
 PERFORM public.domain_control_assert_owner(p_shop,p_actor,p_session_digest);
 IF p_data IS NULL OR jsonb_typeof(p_data)<>'object'
 THEN RAISE EXCEPTION 'DOMAIN_COMMAND_PAYLOAD_INVALID' USING ERRCODE='22023'; END IF;
 IF p_action='REQUEST' THEN
   IF host IS NULL OR token !~ '^[a-f0-9]{64}$'

   THEN RAISE EXCEPTION 'DOMAIN_COMMAND_REQUEST_INVALID' USING ERRCODE='22023'; END IF;
   SELECT * INTO d FROM public.storefront_custom_domains
    WHERE shop_id=p_shop FOR UPDATE;
   IF FOUND THEN
     IF d.hostname=host AND d.status<>'DISABLED' THEN RETURN to_jsonb(d); END IF;
     IF d.status IN ('ACTIVE','PROVISIONING','RECONCILE_REQUIRED')
     THEN RAISE EXCEPTION 'DOMAIN_OFFBOARD_REQUIRED' USING ERRCODE='23514'; END IF;
     UPDATE public.storefront_custom_domains
     SET hostname=host,verification_token=token,status='PENDING',
       cloudflare_hostname_id=NULL,ssl_status='PENDING',verified_at=NULL,
       activated_at=NULL,updated_at=clock_timestamp()
     WHERE shop_id=p_shop RETURNING * INTO d;
   ELSE
     INSERT INTO public.storefront_custom_domains(shop_id,hostname,verification_token,status)
       VALUES(p_shop,host,token,'PENDING') RETURNING * INTO d;
   END IF;
   INSERT INTO public.audit_events(shop_id,user_id,action,detail)
      VALUES(p_shop,p_actor,'STOREFRONT_CUSTOM_DOMAIN_REQUESTED',
       jsonb_build_object('hostname',host));
   RETURN to_jsonb(d);
 END IF;
 SELECT * INTO d FROM public.storefront_custom_domains
    WHERE shop_id=p_shop FOR UPDATE;
 IF NOT FOUND THEN
   IF p_action='READ_OPTIONAL' THEN RETURN NULL; END IF;
   RAISE EXCEPTION 'DOMAIN_NOT_FOUND' USING ERRCODE='P0002';
 END IF;
 IF p_action IN ('READ','READ_OPTIONAL') THEN RETURN to_jsonb(d); END IF;
 IF p_action='DNS_VERIFIED' THEN
   IF d.hostname IS DISTINCT FROM host OR d.verification_token IS DISTINCT FROM token
      OR d.status NOT IN ('PENDING','DNS_VERIFIED')
   THEN RAISE EXCEPTION 'DOMAIN_VERIFY_STATE_CHANGED' USING ERRCODE='23514'; END IF;
   UPDATE public.storefront_custom_domains
    SET status='DNS_VERIFIED',verified_at=clock_timestamp(),updated_at=clock_timestamp()
    WHERE shop_id=p_shop RETURNING * INTO d;
 ELSIF p_action='PROVISION_BEGIN' THEN
   IF d.status<>'DNS_VERIFIED' OR d.cloudflare_hostname_id IS NOT NULL
      OR d.verification_token IS DISTINCT FROM token
      OR d.hostname IS DISTINCT FROM host
   THEN RAISE EXCEPTION 'DOMAIN_PROVISION_STATE_CHANGED' USING ERRCODE='23514'; END IF;
   UPDATE public.storefront_custom_domains SET status='PROVISIONING',
      updated_at=clock_timestamp() WHERE shop_id=p_shop RETURNING * INTO d;
 ELSIF p_action='MARK_RECONCILE' THEN
   IF d.hostname IS DISTINCT FROM host OR d.status<>'PROVISIONING'
   THEN RAISE EXCEPTION 'DOMAIN_RECONCILE_STATE_CHANGED' USING ERRCODE='23514'; END IF;
   UPDATE public.storefront_custom_domains SET status='RECONCILE_REQUIRED',
      updated_at=clock_timestamp() WHERE shop_id=p_shop RETURNING * INTO d;
 ELSIF p_action='SAVE_EDGE' THEN
   IF edge IS NULL OR length(edge)>150 OR edge !~ '^[A-Za-z0-9_-]+$'

      OR d.hostname IS DISTINCT FROM host OR d.status<>'PROVISIONING'
      OR d.cloudflare_hostname_id IS NOT NULL
   THEN RAISE EXCEPTION 'DOMAIN_EDGE_ID_OR_STATE_INVALID' USING ERRCODE='23514'; END IF;
   UPDATE public.storefront_custom_domains
     SET cloudflare_hostname_id=edge,updated_at=clock_timestamp()
     WHERE shop_id=p_shop RETURNING * INTO d;
 ELSIF p_action='REFRESH' THEN
   IF d.hostname IS DISTINCT FROM host OR
     d.cloudflare_hostname_id IS DISTINCT FROM edge OR
     d.status NOT IN ('PROVISIONING','ACTIVE') OR
     (live AND (NOT ssl_active OR d.verified_at IS NULL OR edge IS NULL))
   THEN RAISE EXCEPTION 'DOMAIN_REFRESH_STATE_INVALID' USING ERRCODE='23514'; END IF;
   previous:=d;
   UPDATE public.storefront_custom_domains SET
      status=CASE WHEN live THEN 'ACTIVE' ELSE 'PROVISIONING' END,
      ssl_status=CASE WHEN ssl_active THEN 'ACTIVE' ELSE 'PENDING' END,
      activated_at=CASE WHEN live THEN COALESCE(activated_at,clock_timestamp())
         ELSE NULL END,
      updated_at=clock_timestamp()
     WHERE shop_id=p_shop RETURNING * INTO d;
   UPDATE public.shops SET storefront_active_hostname=CASE WHEN live THEN host ELSE NULL END
     WHERE id=p_shop;
   IF live AND previous.status<>'ACTIVE' THEN
      INSERT INTO public.audit_events(shop_id,user_id,action,detail)
       VALUES(p_shop,p_actor,'STOREFRONT_CUSTOM_DOMAIN_ACTIVATED',
        jsonb_build_object('hostname',host));
   END IF;
 ELSIF p_action='DISABLE_BEGIN' THEN
   IF d.status='RECONCILE_REQUIRED'
   THEN RAISE EXCEPTION 'DOMAIN_PREVIOUS_RECONCILIATION_REQUIRED' USING ERRCODE='23514'; END IF;
   previous:=d;
   UPDATE public.shops SET storefront_active_hostname=NULL WHERE id=p_shop;
   UPDATE public.storefront_custom_domains
     SET status=CASE WHEN d.cloudflare_hostname_id IS NULL
       THEN 'DISABLED' ELSE 'RECONCILE_REQUIRED' END,
       ssl_status=CASE WHEN d.cloudflare_hostname_id IS NULL THEN 'PENDING' ELSE ssl_status END,
       activated_at=NULL,updated_at=clock_timestamp()
     WHERE shop_id=p_shop;
   RETURN to_jsonb(previous);
 ELSIF p_action='DISABLE_FINISH' THEN
   IF d.status<>'RECONCILE_REQUIRED'
      OR d.cloudflare_hostname_id IS DISTINCT FROM edge OR edge IS NULL
   THEN RAISE EXCEPTION 'DOMAIN_OFFBOARD_STATE_INVALID' USING ERRCODE='23514'; END IF;
   UPDATE public.shops SET storefront_active_hostname=NULL WHERE id=p_shop;
   UPDATE public.storefront_custom_domains SET status='DISABLED',
     cloudflare_hostname_id=NULL,ssl_status='PENDING',activated_at=NULL,
     updated_at=clock_timestamp() WHERE shop_id=p_shop RETURNING * INTO d;
   INSERT INTO public.audit_events(shop_id,user_id,action,detail)
      VALUES(p_shop,p_actor,'STOREFRONT_CUSTOM_DOMAIN_DISABLED',
       jsonb_build_object('hostname',d.hostname));
 ELSE
   RAISE EXCEPTION 'DOMAIN_COMMAND_UNKNOWN' USING ERRCODE='22023';
 END IF;
 RETURN to_jsonb(d);
END $command$;
REVOKE ALL ON FUNCTION public.domain_control_command(UUID,UUID,TEXT,TEXT,JSONB)
 FROM PUBLIC,ozzyl_app;
GRANT EXECUTE ON FUNCTION public.domain_control_command(UUID,UUID,TEXT,TEXT,JSONB)
 TO ozzyl_domain_control_writer;

-- The public storefront host lookup is a narrow *read-only* function.
-- Generic app cannot read cross-tenant domain evidence or bypass FORCE RLS;
-- only an exact ACTIVE, TLS-certified, bound hostname yields the PUBLIC slug.
-- This also prevents stale/misconfigured shops mirror values from routing.
CREATE FUNCTION public.resolve_active_storefront_hostname(p_host TEXT)
RETURNS TABLE(shop_id UUID,slug TEXT) LANGUAGE sql STABLE SECURITY DEFINER
 SET search_path=pg_catalog,public AS $lookup$
 SELECT s.id,s.slug FROM public.shops s
 JOIN public.storefront_custom_domains d
   ON d.shop_id=s.id AND d.hostname=p_host
 WHERE s.storefront_active_hostname=p_host
   AND d.status='ACTIVE' AND d.ssl_status='ACTIVE'
   AND d.verified_at IS NOT NULL AND d.cloudflare_hostname_id IS NOT NULL
   AND s.storefront_enabled=true AND s.subscription_disabled_at IS NULL
   AND (s.subscription_mode='ONGOING' OR s.active_until>clock_timestamp())
 LIMIT 1
$lookup$;
REVOKE ALL ON FUNCTION public.resolve_active_storefront_hostname(TEXT)
 FROM PUBLIC,ozzyl_domain_control_writer;
GRANT EXECUTE ON FUNCTION public.resolve_active_storefront_hostname(TEXT)
 TO ozzyl_app;

-- Migration MUST fail closed when a broad inherited/table-level SQL grant
-- makes an ordinary app credential able to forge publication or evidence.
DO $verify$
BEGIN
 IF has_column_privilege('ozzyl_app','public.shops','storefront_active_hostname','UPDATE')
   OR has_any_column_privilege('ozzyl_app','public.storefront_custom_domains','INSERT')
   OR has_any_column_privilege('ozzyl_app','public.storefront_custom_domains','UPDATE')
   OR has_table_privilege('ozzyl_app','public.storefront_custom_domains','DELETE')
   OR pg_has_role('ozzyl_app','ozzyl_domain_control_writer','MEMBER')
   OR has_function_privilege('ozzyl_app',
       'public.domain_control_assert_owner(uuid,uuid,text)','EXECUTE')
   OR has_function_privilege('ozzyl_app',
       'public.domain_control_command(uuid,uuid,text,text,jsonb)','EXECUTE')
   OR has_any_column_privilege('ozzyl_domain_control_writer',
       'public.shops','UPDATE')
   OR has_any_column_privilege('ozzyl_domain_control_writer',
       'public.storefront_custom_domains','SELECT,INSERT,UPDATE')
   OR has_table_privilege('ozzyl_domain_control_writer',
       'public.storefront_custom_domains','DELETE')
   OR has_any_column_privilege('ozzyl_domain_control_writer',
       'public.audit_events','INSERT,UPDATE')
   OR has_table_privilege('ozzyl_domain_control_writer',
       'public.audit_events','DELETE')
   OR NOT has_function_privilege('ozzyl_domain_control_writer',
       'public.domain_control_command(uuid,uuid,text,text,jsonb)','EXECUTE')
  THEN RAISE EXCEPTION '083_DOMAIN_SQL_AUTHORITY_EXPOSED' USING ERRCODE='42501'; END IF;
END $verify$;
