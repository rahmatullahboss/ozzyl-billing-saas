# OPS04 — Pharmacy Owner Activation Readiness (2026-12-12)

**Status:** Source implemented; test evidence below. Pharmacy regulatory activation remains **OFF**. This feature is informational only.

## Owner UX and endpoint
- Product Catalog → **Pharmacy প্রস্তুতি / Pharmacy readiness**, opt-in collapsible button adjacent to existing Global Price Center; does not fetch while closed, has refresh and mobile 360px UX.
- Owner-only `GET /api/shops/:shopId/pharmacy/activation-readiness`, available for diagnostic use even when selling is globally OFF. Real session, active membership, active subscription and fresh shop membership must all pass; other tenants and anonymous users denied. Uses shop-scoped **READ ONLY REPEATABLE READ** PostgreSQL transaction and no-store response.
- Eight checks: explicit server activation switch; independent global Pharmacy approval; HMS source/licence review (always external pending; never falsely inferred); imported HMS reference count; approved OTC/verified product evidence; independently verified active operator; G16 location authority; eligible original supplier-GRN physical lot with printed pack MRP and provenance.
- Result hard-coded `saleAllowed:false`, `activationAuthorized:false`, `noWrites:true`. Neither response nor its HTML button is used by the real checkout, pharmacy GRN, stock, price publisher or operator verification writers.
- Count values are aggregate-only and shop-scoped except HMS public non-PHI reference total; no PHI, credentials, patient fields or direct regulatory licence claims.
- Unknown, missing, invalid or untrusted response fails closed; no green activation state even when all local technical flags appear ready. External source license proof cannot be inferred from records.
- Existing Pharmacy route `/price-quote` is still production-disabled; this feature does not set `ENABLE_MUS04_PHARMACY` or `pharmacy_global_authority.approved`.

## Validation
- Pure readiness policy 3/3 PASS including all simulated local checks complete but sale still denied; invalid counts fail.
- Disposable PostgreSQL18 canonical 299/299 migrations, original HTTP batch/GRN/sale tests 16/16 PASS including Owner-only readiness, anonymous and other-tenant denial, before/after GRN original stock count.
- 360px Chromium 10/10 PASS including button refresh, fail-closed 403 and no write/activation action.
- `npm run typecheck` and `npm run build` PASS.
- Main also contains separately tested Smart Purchase Scan changes; their regression must remain green before any live app swap.
- No live medicine data imported. Pharmacy activation must never be inferred from a successful UI deployment.

## Guarded code-only release
- `scripts/ops04-pharmacy-readiness-live-app.mjs` phases: `build`, `preflight`, `apply`. Exact clean origin/Main source, previous healthy OPS04 app image, existing 299/299 SQL checksums, unchanged Pharmacy disabled state, fresh paired offsite DB+media restore evidence, storage and Compose/PG hash checks are mandatory.
- Uses image `ozzyl-billing:ops04-pharmacy-readiness-20261212` **FROM** current OPS04 image, replacing only compiled server and Web files. No SQL migration job is part of this app-only release.
- Proposed overlay updates only `app.image` plus exact inherited runtime environment references (no credentials written); previous image preserved. Apply requires `OPS04_READINESS_APP_APPLY=YES`; after deploy, anonymously protected readiness 401, real pharmacy quote 404, existing price center 401, HTTP ready 200, healthy Docker/PG and original 299 receipts; rollback on failure.
- **Do not reuse** this pinned release for a later unrelated Main SHA or different installed production schema without fresh review.

Actual Main and Production receipts must be recorded after completing them, not assumed in advance.
