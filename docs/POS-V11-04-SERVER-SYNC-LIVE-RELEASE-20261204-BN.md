# Ozzyl POS V11-04 — Production Server-Synced Business Focus Release

**Date:** 2026-12-04. **Status: LIVE_VERIFIED** for anonymous route safety, database/image/health, and public storefront parity. Authenticated merchant Owner UI smoke remains a separate on-site verification.

## Actual release
- Canonical merged business code SHA **3acf3823dbd233723ca0f3cf8d0f66d4f397ae56**; Docker image `ozzyl-billing:v11-04-sync-3acf382-20261204` with exact matching OCI revision.
- Prior healthy image: `ozzyl-billing:v11-04-a71beaf-20261204`, retained for image-only rollback if required.
- Source/test evidence: fresh isolated PG18 237/237 forward + 237 no-op replay; business focus + storefront tests 7/7 PASS; 390px browser Owner Settings 1/1 PASS; TS unit/typecheck PASS.
- Production guardrail: reused live **11 Compose overlays**, additional image-only override for **both** the existing profile-scoped `migrate` service and the `app` service. No new database/service, Postgres restart, general secret exposure, source DB user changes or financial writer change.
- Resolved initial blocker without extraction of private credentials: the canonical Compose `migrate` service already has the owner DB connection from protected `/data/pos/ozzyl-billing-production/.env.production`; `app` intentionally has no `DATABASE_OWNER_URL`. The release runner loads the private protected Compose environment in process, verifies identical production DB target and one-shot migrator, executes `docker compose --profile setup run --rm --no-deps migrate` and checks canonical receipt.
- Read-only paired encrypted R2 DB+media backup restore previously PASS: 2026-12-04T04:18:18Z; existing scheduled backup unchanged.
- One live `251_shop_business_focus.sql` migration installed: ledger **236 → 237**. App cutover then **healthy**; Docker PostgreSQL container ID unchanged; immutable prior migration checksums verified and none pending. No fake migration ledger or arbitrary SQL applied.

## Live independent checks
- Guarded deploy stdout `V11_FOCUS_SYNC_RELEASE_PASS`: source SHA exact, installed 237, app healthy, 401 for unauthenticated Owner-only business-focus endpoint, Compose other fields unchanged and PostgreSQL container unchanged.
- `node --import tsx scripts/storefront-live-ledger-readonly.ts`: `SOURCE_LEDGER_MATCH`, installed/source 237, unknown/mismatch/pending = 0.
- `node scripts/v11-02-live-storefront-public-readonly.mjs`: `LIVE_STOREFRONT_PUBLIC_PARITY_PASS`, 1 enabled shop, 2 published eligible products, 2 publicly visible products; disabled storefront 404, readiness true; no shop/catalog write.
- Post-cutover guarded `--dry-run` verifies the same 237 receipts, no pending migration, healthy App/DB, live overlay count now 12 and no non-image Compose drift.
- Exact source image provenance: `docker inspect` yielded reviewed SHA **3acf3823dbd233723ca0f3cf8d0f66d4f397ae56**, health **healthy**.
- Owner-only API verification is deliberately limited to anonymous 401 plus independent PG18 authenticated tests; production merchant credentials were not used and no live merchant focus value was changed.

## Next actions / exclusions
- Owner can log into Account Settings and select one of Retail/Grocery/Wholesale/Pharmacy/Electronics/Online then explicitly Save; a second authenticated device should refresh and show same value. This does not switch licensed modules or tax/payment provider automatically.
- Physical receipt/USB/BLE and signed Android owner UAT still pending; offline G15 saves draft/Hold only. External payments, GL accounting and fiscal VAT requirements are separate roadmap tasks.
- Future redeploy should use the already applied canonical 237 schema (no duplicate migration) and preserve the 12-overlay Compose stack and rollback image. If later adding migration 252, reserve and validate through canonical manifest and backup first.
