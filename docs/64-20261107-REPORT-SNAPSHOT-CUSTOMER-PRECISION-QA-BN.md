# Ozzyl Billing — F3 Report Snapshots, F7 Customer/Tax Precision and F9 Error Boundary

**Date:** 2026-11-07 (Asia/Dhaka)
**Source candidate:** `fix/billing-report-snapshot-20261107` based on initially inspected `af233b8`; exact commit recorded on merge.
**Scope:** Fastify/PostgreSQL existing monolith, no new Worker, queue, ledger or SQL migration.

## Verified corrections

1. **Report snapshot (F3 partial):** `scopedTx` accepts explicit `readOnly` and retains the original transaction semantics by default. Sales Report, Owner CSV export, cashier own-today list+total, Expense detail/list/report/export, Retail top-products/daily/current-cost valuation, and Customer directory/history now use PostgreSQL `REPEATABLE READ READ ONLY`. Owner authorization and forced RLS continue to apply. Expense read authorization uses a consistent snapshot without `FOR SHARE`; expense **writes** still take the original share locks.
2. **Customer statement:** The previous multiple-query customer detail used a normal READ COMMITTED transaction and direct unsafe `Number()` casts for balance totals. It now uses one consistent read snapshot and `reportMinor` safe-integer conversion. Customer History selects `tracked_order` from immutable invoices instead of always returning false; optional credit/delivery memos now display a distinct Bengali label. Normal one-click billing/checkout remains unchanged.
3. **F7 partial tax history:** Historical numeric tax snapshot subtotal, tax, and total now pass through `exactHistoricalTaxMinor`. A PostgreSQL decimal beyond JS MAX_SAFE_INTEGER or a malformed value is rejected (`TAX_SNAPSHOT_OVERFLOW` / `INVALID_TAX_SNAPSHOT`) rather than silently rounded. Production tax activation remains OFF; no tax policy was enabled.
4. **F9 partial:** `HttpError` moved to `src/http-error.ts`. Expense and Order repositories no longer import `app.ts` (Fastify bootstrap), while the existing `src/app.ts` re-export preserves original test/API class identity and responses.

## Real isolated QA evidence

- `ORDER_AGENT01_QA_PORT=55492 npx tsx scripts/verify-retail-qa.ts`: **103 PASS, 0 FAIL, 4 gated SKIP** (107 tests), migration 20-version replay twice, 22-table local backup/restore fingerprints, 17 synthetic forced-RLS checks and no production data modification.
- New native PostgreSQL concurrency test: one read-only repeatable-read report reads tenant-scoped categories before and after concurrent owner inserts; two reads retain the original snapshot; a fresh report sees the later insert; cross-tenant data remains hidden; attempted write in read-only transaction rejected with PG `25006`. Default scoped **write** transaction remains writable.
- Customer API native PG CRUD, cashier/owner restrictions, tenant boundary, multiple instant bills, newly created zero-paid tracked credit memo, statement total/collected/due and `trackedOrder=true`: PASS. Test fixture cleanup updated for materialized default tax policy.
- Retail R04 actual PG analytics independently **1/1 PASS**. Media/Audit/QA-only tax specialized tests **8/8 PASS**.
- Retail UX browser (Customer, Product Cost, Staff, Delivery filters, Refund, receipt) **5/5 PASS**, three batches isolated.
- `npm run typecheck`, `npm run build`, operations **18/18 PASS**, `npm audit --omit=dev --audit-level=high`: **0 high vulnerabilities**. Large frontend chunk warning remains.
- Independent read-only focused code review: **NO P0/P1** in candidate diff. The reviewer did **not** run tests and did not approve rollout.

## Not yet completed

- **F3 remains PARTIAL** until deterministic request-level concurrent post/void/payment/refund interleaving demonstrates that each entire production report payload reconciles. Synthetic scoped transaction evidence is not the same as real HTTP concurrency/production load verification.
- **F7 remains PARTIAL** until remaining money aggregates in other modules have contract-wide exactness acceptance and the long-term decimal-string API contract is decided.
- **F9 remains PARTIAL**. Core expense/order repository's bootstrap error dependency was removed, but full modular decomposition and stale ERD/architecture documentation corrections remain open.
- Dedicated paid tracked-order refund/return and tax-on-credit are still blocked, by design. No claimed support for bank/provider settlement, nonempty real product media, hardware printer UAT, PITR/RTO or F5/F6/F8 completion.
- This evidence is from isolated QA. Production release requires current-main rebase/cherry-pick, full exact-SHA QA, fresh encrypted offsite production DB+media backup, independently restored copy, rollback image and verified app-only deployment; **no live deployment claimed by this report**.
