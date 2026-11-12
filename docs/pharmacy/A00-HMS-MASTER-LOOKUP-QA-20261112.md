# A00 Pharmacy — HMS Medicine Master read-only integration (2026-11-12)

**Scope:** Ozzyl Billing existing Fastify/PostgreSQL backend + shared React/Vite/Capacitor frontend. **Status:** source-ready/read-only; actual HMS import and production Pharmacy Mode NOT activated.

## Verified HMS source mapping

The connected HMS source `migrations/0060_master_drugs_schema.sql` defines `master_drugs(id,brand_name,generic_id,company_id,form,strength,price,pack_size)` with joins to `master_generics(id,name)` and `master_companies(id,name)`. Its `src/modules/medication/infrastructure/catalog-store.ts` uses the same join projection as the existing Ozzyl importer. Only NON-PHI medicine-master data is allowed. No source database export, credentials, real record count, or real customer/patient data was accessed in this task. An old HMS migration comment quotes 17,589 brands; that is historical seed metadata, **not** a certified source count.

## Implemented

- `src/pharmacy/medicine-lookup-routes.ts`: GET `/api/shops/:shopId/pharmacy/medicines?q=...`, 2–80-char query, shop membership check, 25/min rate limit, literal-prefix brand/generic search (max 25), read-only scoped PostgreSQL transaction. If catalog table missing, explicit 503 `HMS_MEDICINE_CATALOG_NOT_READY`, rather than silently querying unrelated Retail products.
- Reuse existing `src/pharmacy/medex-adapter.ts` only when local HMS master has no matches and **explicit** `OZZYL_MEDEX_FALLBACK_ALLOWED=true`. Default false; no external scraping/request, no MedEx data persisted, no false DGDA verification.
- Result fields are only public reference identity and catalog-record price. `saleAllowed:false` is returned **always**. No creation of Pharmacy products, medicine checkout, batch debit, cash posting, prescription validation, or operator accreditation through this endpoint.
- Existing owner Product Catalog has a third `Medicine Master` tab with accessible desktop/mobile debounced lookup; UI explicitly states reference-only. Shared Web/Capacitor code reused; no new application or checkout.
- `docs/pharmacy/sql/UNNUMBERED-medicine-reference-catalog-candidate.sql` is a **non-executable production candidate**, tested only on disposable PG. It defines a global non-PHI catalog with brand/generic prefix indexes and runtime `ozzyl_app` **SELECT-only** permissions. The old Pharmacy migration 029 is never merged; there is **NO new numbered SQL or manifest mutation** while Coupon 065 is pending.

## Exact local QA

- `OZZYL_RETAIL_BROWSER_QA=pharmacy-lookup npx tsx scripts/verify-retail-qa.ts`: isolated disposable PG18, 60/60 migrations applied, replay 0 new/60 skipped; one integration suite **PASS**. Test provisions separate synthetic Owner shops; validates missing schema 503, SQL role SELECT/no INSERT/UPDATE/DELETE, approved two-item HMS NDJSON dry-run/apply/reapply, identical row counts, post-import lookup, literal wildcard escape, no Shop A impersonation with Shop B cookie, and rejects upstream medicine price drift without updating imported rows. The candidate schema was applied in the disposable test DB only.
- `npm run typecheck` **PASS**; `npm run build` **PASS** (web and Fastify).
- `npm run test:pharmacy:source`: **49/49 PASS**; `npm run test:pharmacy:medex`: **3/3 PASS**. No production DB changes.
- Local QA restore snapshot checks passed, **not** an independent production encrypted PostgreSQL+private-media R2 paired restore and NOT production release approval.

## Remaining before live Pharmacy

1. Finish and reconcile active Coupon 065 migration and Issue #23 auth boundaries, then reserve a unique next forward-only Pharmacy migration number. Install `medicine_reference_catalog` via reviewed immutable migration and prove security/restore on exact source SHA.
2. Measure real HMS `master_drugs` count and source export SHA independently; strict importer requires complete brand/generic/company/strength/form, so any incomplete left-join rows must be reported and reconciled, not silently marked imported. Owner-approved non-PHI export to offline QA → verify every imported key/field → authorized live import after recovery gate. Never include prescriptions, encounters or patients.
3. Explicit MedEx automated-use/retention/redistribution permission before enabling fallback; imported MedEx candidates must not be claimed DGDA verified.
4. Canonical Pharmacy shop opt-in, manufacturer/medicine regulatory identity and operator authority; batch/expiry/FEFO receipt-lot cost, canonical stock/checkout/delivery/refund and exact original-batch partial return SQL transaction/locks. Unknown OTC/prescription status stays fail-closed. No free-text bypass for actual Pharmacy dispensing.
5. Isolated PG18 concurrency, two-shop FORCE RLS, Owner/Cashier/browser/Android and return tests, independent production encrypted DB+media restore, and security Issue #23 clearance. **Production Pharmacy Mode OFF** until those gates pass.
