# GL05AH — Restricted Tracked Original Invoice+COGS private DB functions LIVE

Date 2026-12-14. Exact Main/source `389bc28777d03aea8cf3bdac50833cdb24d1ae4e`. App image `ozzyl-billing:gl05ah-private-tracked-pair-20261214`.

## Scope
- Forward-only `sql/341_gl_tracked_original_source_guard.sql` and `sql/342_gl_tracked_original_pair_writer_private.sql`: existing vetted GL05AD source snapshot guard and Owner-only atomic pair journal functions.
- Full source check reads historical tracked invoice, exact handover/location/stock SALE and approved COGS cost. Pair commits Invoice and COGS together or rolls both back, unique source and receipt replay preserved. **No** HTTP route for ordinary merchant/app, no generic app/PUBLIC Execute, no automatic original posting, no merchant financial rows created during migration.
- Restricted functions owned by owner DB migration role. This is **not** complete posting capability for merchants; GL05AF partial Return adjustment remains read-only and independent bank/merchant source evidence is still outstanding. No tracked Return reversal is enabled.

## Verification
- `env -u CI NODE_ENV=test node --import tsx scripts/gl05ag-tracked-readback-pg18-qa.mjs`: canonical PostgreSQL18 migrations 328/328 and replay 0/328, synthetic real immutable tracked Invoice/COGS receipts, Owner/Cashier/cross-shop/revocation, generic app direct journal INSERT/SELECT and four private function EXECUTE denied.
- `env -u CI NODE_ENV=test node scripts/gl05ah-tracked-pair-pg18-qa.mjs`: existing GL05L full fixture, canonical SQL340/341/342, real positive atomic pair, concurrent same-source replay, orphan rollback on missing COGS mapping, closed period, physical two-line source and mixed Return negatives, cross-tenant app denial **1/1 PASS**.
- `npm run build`: complete TypeScript/Web/API PASS. Existing chunk/zod warnings only. No native Android package built, shared React still reused.
- `node --import tsx scripts/gl05ah-private-tracked-pair-live-release.mjs preflight` -> `GL05AH_PREFLIGHT_PASS`, previous GL05AG healthy image, exact source allowlist, OCI and SQL file SHA256, canonical ledger 326/326 match, paired verified backup younger than 12 hours, storage and Compose/role/env.
- `GL05AH_OPERATOR_RELEASE=YES node --import tsx scripts/gl05ah-private-tracked-pair-live-release.mjs apply` -> `GL05AH_LIVE_VERIFIED`: 326→328, previous migration hash parity, function owner-only access, healthy image, exact existing app env/host mounts, same PostgreSQL container, financial/stock row census unchanged, anonymous Return/Restaurant endpoints 401, rollback not required.
- No authenticated merchant production posting or actual bank settlement validation was run. Old GL05AG image retained for app rollback; forward SQL migrations remain immutable. 
