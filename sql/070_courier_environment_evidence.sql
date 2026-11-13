-- 070: Persist the Pathao environment at booking time so a sandbox
-- consignment can NEVER be misrepresented as a production parcel in UI.
-- Existing Steadfast shipments are production-only and remain unchanged.
ALTER TABLE storefront_courier_shipments
  ADD COLUMN provider_environment TEXT NOT NULL DEFAULT 'PRODUCTION'
    CHECK(provider_environment IN ('SANDBOX','PRODUCTION'));
ALTER TABLE storefront_courier_shipments
  ADD CONSTRAINT storefront_pathao_environment_scope
    CHECK(provider='PATHAO' OR provider_environment='PRODUCTION');
