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
GRANT USAGE ON SCHEMA public TO ozzyl_domain_control_writer;
GRANT SELECT ON public.shops,public.storefront_custom_domains TO ozzyl_domain_control_writer;
GRANT INSERT ON public.storefront_custom_domains TO ozzyl_domain_control_writer;
GRANT UPDATE(hostname,verification_token,status,cloudflare_hostname_id,ssl_status,
 verified_at,activated_at,updated_at) ON public.storefront_custom_domains
 TO ozzyl_domain_control_writer;
GRANT UPDATE(storefront_active_hostname) ON public.shops TO ozzyl_domain_control_writer;
GRANT INSERT ON public.audit_events TO ozzyl_domain_control_writer;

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
   OR NOT has_column_privilege('ozzyl_domain_control_writer',
       'public.shops','storefront_active_hostname','UPDATE')
   OR NOT has_any_column_privilege('ozzyl_domain_control_writer',
       'public.storefront_custom_domains','UPDATE')
 THEN RAISE EXCEPTION '083_DOMAIN_SQL_AUTHORITY_EXPOSED' USING ERRCODE='42501'; END IF;
END $verify$;
