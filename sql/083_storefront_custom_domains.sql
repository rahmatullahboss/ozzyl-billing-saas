-- Shops are the existing globally addressable public slug directory. Only an ACTIVE
-- edge-verified hostname is mirrored here, for a no-RLS-bypass public host lookup.
ALTER TABLE shops ADD COLUMN storefront_active_hostname TEXT UNIQUE;
GRANT UPDATE(storefront_active_hostname) ON shops TO ozzyl_app;

-- 083: One verified TLS-bound custom storefront domain per shop.
-- DNS ownership is not sufficient for ACTIVE; edge custom hostname and SSL must both be active.
CREATE TABLE storefront_custom_domains (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 shop_id UUID NOT NULL UNIQUE REFERENCES shops(id),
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
CREATE INDEX storefront_custom_domains_shop_state ON storefront_custom_domains(shop_id,status);
ALTER TABLE storefront_custom_domains ENABLE ROW LEVEL SECURITY;
ALTER TABLE storefront_custom_domains FORCE ROW LEVEL SECURITY;
CREATE POLICY storefront_domains_tenant ON storefront_custom_domains FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON storefront_custom_domains FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON storefront_custom_domains TO ozzyl_app;
GRANT UPDATE(hostname,verification_token,status,cloudflare_hostname_id,ssl_status,
 verified_at,activated_at,updated_at) ON storefront_custom_domains TO ozzyl_app;
