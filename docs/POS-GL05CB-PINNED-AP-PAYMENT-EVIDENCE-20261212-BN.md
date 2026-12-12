# GL-05CB — Source-pinned Production app-only release of GL05BZ

**Date:** 2026-12-12. **Exact Production parent:** `cbd761f91223f2b7d4dd35e26e80f8bb39305c2e`, image `ozzyl-billing:gl05bx-ap-full-cohort-20261212`.

The already-merged Main feature `caea7bd3f4c5df4c4571c71dc2ca2ffdb04dad66` adds **Owner Supplier AP recorded payment method audit**. Current Main has concurrently developed unrelated code and is **not** deployed wholesale. GL05CB pins the exact running parent and copies only the six functional/test files needed for GL05BZ, a dedicated Dockerfile, source allowlist/rollback release gate and this document.

## Release invariants

- No PostgreSQL migrations or changes to tenant financial tables; schema **299** and canonical SQL300 receipt SHA preserved.
- UI displays Cash, `MANUAL_BANK` and `MANUAL_MOBILE` recorded-only payment count/amount totals for complete cohorts of 0–10,000; 10,001+ returns overflow with all counts/amounts NULL. Bad source amount totals hidden. Only Owner session, bounded query, shop RLS, read-only transaction and no-store.
- **All financial approval flags remain false**: no bank or cash payout verified, no independently approved account mapping, no payable journal posting; app generic journal INSERT/SELECT and private AP procedure execution remain denied.
- Image inherits GL05BX and replaces only compiled Web and API bundles; same `VITE_ENABLE_G07_CYCLE_COUNT=true` and `VITE_ENABLE_G08_PRODUCT_VARIANTS=true` Web flags. Inventory and pharmacy feature flags unchanged.
- Source-pinned release script `scripts/gl05cb-runtime-parity-app-release.mjs` checks exact live parent, candidate source SHA, inherited image labels/runtime, PostgreSQL Compose hash, current runtime HostConfig/security/environment/ports/volumes, 29 preserved override keys, recent paired encrypted R2 DB and private-media backup/isolated restore marker, finance row counts, Owner 401 and readiness HTTP 200. App-only overlay uses environment references, never literal credentials.
- Historical original app Compose hash was not reconstructible and must not be assumed to match. This is a controlled app-only **runtime parity** rebaseline; no unrelated service change. Fail preflight if Docker or PostgreSQL state changes concurrently; rollback to GL05BX if post-cutover checks fail.

## Expected execution

`node scripts/gl05cb-runtime-parity-app-release.mjs preflight` is no-change. `GL05CB_APPROVED_APP_REBASELINE=YES node scripts/gl05cb-runtime-parity-app-release.mjs app` is the guarded cutover with rollback. A source branch/image build/preflight does **not** establish LIVE; independently read back image/source label, bundle, new Owner API HTTP401, health, unchanged DB and NO_GO audit after cutover.

**Financial Posting remains NO-GO.** The live merchant still needs authentic supplier transactions, independent mapping authorization, source-linked GL journal proof and bank/cash settlement evidence. Do not fabricate transactions or auto-certify recorded manual payment.
