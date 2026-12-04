# Ozzyl POS V11-04 — Server-Synced Business Focus Acceptance

Date: 2026-12-04. Scope: Owner Account Settings business type **only**. Historical first slice used a device-local guide; this second slice makes the selection authoritative per shop in existing PostgreSQL, without introducing a second settings engine or automatic feature activation.

## Implementation and reuse
- Canonical stored source: existing `shops` control-plane row. Forward migration `sql/251_shop_business_focus.sql`: `business_focus` defaults `GENERAL`; `business_focus_version` starts 0; CHECK enum and bounded version; ozzyl_app UPDATE grant restricted to exactly these columns. No customer, invoice, stock, payment or capability records migrated or backfilled.
- Shared value validation: `shared/business-focus-contract.ts`. Six values: GENERAL/GROCERY/WHOLESALE/PHARMACY/ELECTRONICS/ONLINE.
- Existing Owner Onboarding API extended in `src/retail/onboarding-routes.ts`: GET and PUT `/api/shops/:shopId/onboarding/business-focus`; no new server/system/DB. Both enforce signed-in Owner and exact shop membership. PUT takes `{focus,expectedVersion}`; checks membership again under a row lock in the same shop-scoped transaction, compares versions, writes updated focus/version and scoped audit event atomically. Stale 409 and schema/input errors 422; repeated same-focus request is no-op without extra audit. Return `advisoryOnly:true`.
- Existing Owner Settings component `web/retail/BusinessSetupGuide.tsx` reads server state; selected focus is a draft until explicit Save. Mobile, Bangla/English, refresh-on-stale, multi-device and shop switch support. Previous browser-only `localStorage` preference is **not** authoritative anymore and cannot silently override server data. Feature/Provider/Tax/SMS stays untouched; cashier never sees the controls.
- Canonical capability activation remains `CommerceCapabilitiesSettings` plus `commerce-shop-capability-authority.ts`. Business focus is only recommended navigation; no automatic entitlement, subscriber upgrade, VAT/sender authorization or storefront publication.

## Exact local acceptance
- Fresh isolated PostgreSQL 18 test cluster: apply 237/237 scripts, repeat 0 applied/237 skipped, independent domain/owner store controls and added Focus API tests 7/7 PASS.
- API test asserts: no-login 401; invalid shop/input 422; cashier/cross-tenant 403; owner default GENERAL; explicit write and version increment; no-op same focus; stale 409; simultaneous conflicting updates one success/one 409; two shop isolation; owner revocation rejection; exactly-scoped audit history; no invoice created; restricted column grants verified.
- Mobile Playwright 390px mock: 1/1 PASS including explicit Save, server read after reload, cross-shop isolation, simulated stale second-device update and refresh, owner/cashier visibility and no unrelated API write.
- Focus unit test 1/1 PASS, TypeScript PASS and diff check PASS. Code changes include an additive schema migration; do **not** report Production ready without canonical migration, release readiness and live endpoint probes.

## Production release and rollback contract
1. Verify deployed image identity, current 236-file migration checksum prefix, signed scheduled backup/DB+media evidence and storage capacity. Keep all existing Compose overlays and writer credentials unchanged.
2. Use only the canonical migrator with matching reviewed application image and target production owner credential; never import developer local DB credentials or call DDL through the app login. Expect **one** 251 forward migration, installed receipts 237, then no-op. If checksum mismatch or unknown history, STOP.
3. Roll out the reviewed App image preserving existing Compose overlays, no Postgres restart; verify /api/ready, app health, image SHA, schema ledger, public storefront parity and new route availability by authorized owner session when available.
4. This additive migration is deliberately backward-compatible with the previous image (new default columns only). Rollback switches application image back; do not delete new columns or rewrite migration history.

## Exclusions
- This is **not** full business-type automation. Real hardware checks, complete V11-05 business-flow acceptance, V11-07 offline committed sales, VAT/Mushak compliance, external payments, staff payroll, account ledger and Restaurant POS remain separate tickets.
