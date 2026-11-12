# A00 — Quick-Sale Catalog Persistence + Pharmacy safe forward-port (2026-11-12)

## Scope / owner decision

Repository `rahmatullahboss/ozzyl-billing-saas`. Continue the existing Fastify/PostgreSQL checkout and shared React/Vite/Capacitor Android interface. No duplicate checkout, second database, or new medicine-selling backend.

**Quick Sale runtime change:** for a merchant OWNER, the Free-text bill line now defaults to "Save this item for future bills" (individual checkbox). The existing `POST /api/shops/:shopId/bills` accepts optional `saveToCatalog: true` only on previously unlinked lines. Exact price, name and cash payment are posted as before. While the invoice transaction is still open, the backend inserts each selected new product into the existing `catalog_products` as `track_stock=false`, `stock_on_hand=0`. One commit covers invoice/payment/idempotency/catalog/audit. A repeated identical idempotency key replays the same invoice and never creates another catalog product. Case-insensitive existing names are reused without overwriting existing product prices or reactivating disabled products. A disabled-name collision returns 409 and rolls back the entire request; the operator can uncheck the save checkbox and sell a free-text item. A name over 160 characters cannot be saved. The actor must be OWNER both before the transaction and after fresh membership re-check; CASHIER continues to bill free-text without creating reusable catalog entries.

**Shop reuse:** on a server-acknowledged successful bill, the existing product list is refreshed for the next sale; search and the existing product picker can find the saved untracked product. No phantom inventory is created or deducted. This feature does not affect credit/deferred tracked orders or pharmacy dispensing.

## Pharmacy status — integrated safe source only, NO live mode

Current `main` already contains Agent 11's HMS importer, source reconciliation, FEFO planner and dispensing-policy foundation. This A00 branch reuses those files unchanged, adds the previously unmerged MedEx adapter and original-sale batch-return planner, and does **not** import the diverged 2026-11-08 Pharmacy branch wholesale:

- `scripts/import-hms-medicines.mjs`: strictly non-PHI HMS `master_drugs`, `master_generics`, `master_companies` approved master import parser, count/hash identity checks and explicit owner apply guard. A real export and PostgreSQL import have NOT been performed.
- `src/pharmacy/hms-import-reconcile.mjs`: reject re-import drift, never overwrite verified entries.
- `src/pharmacy/medex-adapter.ts`: bounded HTTPS-only MedEx fallback, explicit `OZZYL_MEDEX_FALLBACK_ALLOWED` flag OFF by default. Not wired to live API and no commercial automated-use authorization or live retrieval certificate.
- `src/pharmacy/fefo-allocation.ts`, `dispensing-policy.ts`, `original-batch-targets.ts`: pure source-only policy and original lot return planning; no financial SQL writes, and not callable as a dispensing bypass.
- Related Agent 11 design/QA provenance under `docs/pharmacy/`. Historical milestones in those documents are not production certification.

**No `pharmacy_mode` migration or app route registered.** Old `029_pharmacy_mode.sql` collides with immutable main `029_catalog_measured_units.sql`. Current main has 064 auth/membership migration and another team has an ongoing `065` coupon namespace. Pharmacy needs A00-coordinated **next unique forward-only** SQL version AFTER these are reconciled. No live HMS master export, no real medicine import count, no DGDA verified legal class/operator proof, no MedEx commercial license certificate, no atomic batch/FEFO checkout/partial return PostgreSQL integration. The server must fail closed until all gates pass. **Do NOT claim Pharmacy Mode complete or production enabled.**

## QA evidence, exact worktree candidate

- Isolated local PostgreSQL 18 QA: `OZZYL_RETAIL_BROWSER_QA=quick-save npx tsx scripts/verify-retail-qa.ts` — migrations apply 60 and replay 60, 1 dedicated API suite PASS for owner/cashier, RLS/cross-shop, duplicate, idempotent replay, payment mismatch, inactive-name collision, source+restored schema check PASS. Synthetic shop/user fixtures only; no production data writes.
- Pharmacy source suites `npm run test:pharmacy:source` **49/49 PASS**.
- MedEx bounded/disabled adapter `npm run test:pharmacy:medex` **3/3 PASS**.
- `npm run typecheck` PASS; `npm run build` PASS on task branch.
- **NOT RUN / NOT CERTIFIED:** real Pharmacy PostgreSQL receiving/dispensing/FEFO, full browser checkout on this exact candidate, Android device QA, whole legacy suite with Auth #23 signup HOLD, production R2 DB+private media restore, MedEx licensed fetch, HMS source count and import count parity.

## Release decision

Source integration alone is not production deployment. Before any production rollout: security Issue #23 resolved with positive/negative tests, exact main SHA combined regression, current encrypted R2 DB+private media independent restore, APP role/RLS evidence, production smoke and Android compatibility check. Keep Pharmacy inactive; do not bypass the security HOLD to make a signup E2E pass.
