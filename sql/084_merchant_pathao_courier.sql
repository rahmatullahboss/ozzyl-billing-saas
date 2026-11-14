-- 084: Optional merchant-owned Pathao provider account, independent of Steadfast.
-- Forward-only additive candidate. Historical 067 Warranty never altered.
ALTER TABLE shop_courier_settings
 DROP CONSTRAINT shop_courier_settings_provider_check;
ALTER TABLE shop_courier_settings
 ADD CONSTRAINT shop_courier_settings_provider_check
 CHECK(provider IN ('STEADFAST','PATHAO'));
ALTER TABLE shop_courier_settings
 DROP CONSTRAINT courier_autobook_requires_credentials;
ALTER TABLE shop_courier_settings
 ADD CONSTRAINT courier_autobook_requires_credentials
 CHECK(auto_book_on_accept=false OR provider='PATHAO' OR credential_envelope IS NOT NULL);

CREATE TABLE shop_pathao_settings (
 shop_id UUID PRIMARY KEY REFERENCES shops(id),
 credential_envelope TEXT NOT NULL CHECK(length(credential_envelope) BETWEEN 90 AND 4096),
 store_id BIGINT NOT NULL CHECK(store_id BETWEEN 1 AND 9223372036854775807),
 environment TEXT NOT NULL CHECK(environment IN ('SANDBOX','PRODUCTION')),
 updated_by UUID NOT NULL REFERENCES users(id),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE shop_pathao_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_pathao_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY pathao_settings_tenant ON shop_pathao_settings FOR ALL
 USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid)
 WITH CHECK(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
REVOKE ALL ON shop_pathao_settings FROM PUBLIC,ozzyl_app;
GRANT SELECT,INSERT ON shop_pathao_settings TO ozzyl_app;
GRANT UPDATE(credential_envelope,store_id,environment,updated_by,updated_at)
 ON shop_pathao_settings TO ozzyl_app;

ALTER TABLE storefront_courier_shipments
 DROP CONSTRAINT storefront_courier_shipments_provider_check;
ALTER TABLE storefront_courier_shipments
 ADD CONSTRAINT storefront_courier_shipments_provider_check
 CHECK(provider IN ('STEADFAST','PATHAO'));
ALTER TABLE storefront_courier_shipments
 ADD COLUMN package_weight_kg NUMERIC(4,2) CHECK(package_weight_kg BETWEEN 0.50 AND 10.00),
 ADD COLUMN package_quantity INT NOT NULL DEFAULT 1 CHECK(package_quantity BETWEEN 1 AND 50);
ALTER TABLE storefront_courier_shipments
 ADD CONSTRAINT pathao_shipment_requires_declared_weight
 CHECK(provider<>'PATHAO' OR package_weight_kg IS NOT NULL);

-- For historical Steadfast rows, keep provider selection and all keys intact.
-- No auto-upgrade of any shop to Pathao, no provider calls or courier dispatch.
