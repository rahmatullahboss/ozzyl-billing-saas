# A00 Master Coordinator — 039 Supplier Paid Return BigInt Parity Integration

**Date:** 2026-11-10 · Asia/Dhaka
**Repo:** rahmatullahboss/ozzyl-billing-saas
**Previous QA-integrated parent:** `d8107cc0e0b8533c0be7909785cfffde11e20c43`, branch `integration/pos-039-qa-reviewed-20261110`
**Agent04 pure domain source:** `38301bb6b840ecabdcc4c670779ca259e8077bdd`, branch `task/pos-agent04-supplier-domain-logic-20261110`
**New isolated coordinator branch:** `integration/pos-039-domain-parity-20261110`
**Change scope:** app return-calculation validation + pure domain helper/tests + parity test + this report. No SQL, migration, manifest, production environment or main change.

## Code review decision

The existing `shared/supplier-paid-return.ts` `splitSupplierReturnCredit()` checks only current original, paid, prior AP offset and current physical credit. It correctly splits legitimate amounts but cannot independently detect contradictory historic physical-return credits, refund receivables and manually received refund evidence. Agent04's `planSupplierPaidReturnAllocation()` strengthens the pure finance boundary with verified aggregates and the existing cumulative half-up planner.

Coordinator integrated Agent04's original `shared/supplier-paid-return-allocation.ts` and its original 32 top-level tests into the 039 QA-reviewed branch. `src/retail/purchase-routes.ts` now:
- under existing Owner/shop validation, idempotency and the parent Purchase Order FOR UPDATE lock, obtains **five independent correlated sums** scoped by `shop_id/payable_id`: original payment, existing AP offset, existing receivables, independently recorded refund receipts and original physical return credits;
- passes exact decimal-string aggregates and original immutable receipt-line quantities/cost to `planSupplierPaidReturnAllocation`, preserves original `planSupplierReturnCredit` check and compares computed physical credit;
- fails the **whole transaction** with HTTP `409 SUPPLIER_AP_LEDGER_INCONSISTENT` on mismatched/unsafe historical finances instead of silently posting another stock return or supplier claim;
- derives actual AP offset and new claim from the validated plan, preserving existing API keys, response semantics, inventory and audit event shape;
- leaves original `splitSupplierReturnCredit` exported for existing tests/backward compatibility, but the financial return route now uses the stronger planner.

This is nonposting pure validation/return split only: original supplier payment, bank, cash drawer and expense remain untouched by a recorded-only supplier refund receipt. No new database privileges or SQL schema changes.

## Coordinator testing on this combined source

1. `npm run typecheck`: **PASS**.
2. `npm run build`: **PASS**, Vite's preexisting >500 kB chunk advisory only.
3. `node --import tsx --test tests/supplier-paid-return-allocation.test.ts tests/supplier-paid-return-money.test.ts tests/supplier-return-credit.test.ts`: **53 PASS / 0 FAIL / 0 SKIP** (Agent04 pure domain 32 + old 039 money and original cumulative rounding).
4. `node --import tsx --test tests/supplier-paid-return-planner-parity.test.ts tests/supplier-paid-return-allocation.test.ts`: **34 PASS / 0 FAIL / 0 SKIP**. New parity test compares exactly **2,250** valid cumulative physical return allocations from old 039 splitter vs new rich planner, with independent refund-receipt evidence updates; second test proves malformed history is rejected by the stronger planner. The initial test assertion accidentally expected 2,265 (the actual deterministic scenario set is 2,250); corrected test-count assertion before the successful rerun, no business code change.
5. `POSNEXT04_BROWSER=1 node --import tsx scripts/verify-supplier-paid-return-039.mjs` via serial local PG18 QA lock: **35 migrations applied, 35 replay skipped**, 039 Supplier/Refund/Stock/038 Cash Refund suites **66 PASS, 0 FAIL, 0 SKIP**, Playwright **2/2 browser spec files PASS**, task-owned random disposable QA database and isolated executor login both dropped.

Testing is entirely against localhost PostgreSQL 18 synthetic data; it does NOT certify a real approved production-copy upgrade, independent encrypted DB + private-media recovery, bank reconciliation or merchant physical device UAT. The previously reported Agent01 full matrix (71 native files and 44 browser spec files) was run on the exact earlier 039 source, **not on this modified final integration SHA**; do not relabel those as final-source regressions. A00 must rerun/instruct final full regression after this code change before release decision.

## Remaining production gates (HOLD)
- A00 inspection of every applicable persistent `schema_migrations` ledger, especially old vs revised 038 digest and 039 presence, with non-mutating read-only proof; if already applied different checksum, do not overwrite migration, request additive remediation.
- Authorized sanitized restored production-like DB historical upgrade and independent encrypted DB/private R2 media recovery with hash/source reconciliation.
- Full exact final-SHA native/browser regression, plus physical merchant cash drawer/thermal/label printer/scanner UAT and dedicated safe production cash executor secret provision/least-privilege verification.
- No `main` merge, live migration or deployment in this review.

**Decision: DOMAIN PARITY INTEGRATED / LOCAL FOCUSED QA PASS / PRODUCTION NO-GO.**
