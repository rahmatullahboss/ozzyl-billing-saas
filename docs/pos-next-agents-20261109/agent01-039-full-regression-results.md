# Agent 01 — POS 039 Full Native + Browser Regression Evidence

**Date:** 2026-11-10 · **Agent:** POSNEXT-01 · **Status: READY_FOR_COORDINATOR_REVIEW (NOT RELEASE GO)**

- **Repository:** `rahmatullahboss/ozzyl-billing-saas`
- **EXACT frozen product/SQL/manifest source SHA:** `88ea632f6ffa75bb82cb19d555636da14d861ba4`
- **Frozen source branch:** `task/pos-agent04-paid-return-039-20261110`
- **QA-only branch:** `task/pos-agent01-039-full-regression-20261110`
- **Final QA code commit before this evidence document:** `68d986b577b87011e51403096d339933948a1cf8`
- Test runner added `93ca720d97e7ab2b046869f85fcb4302ae1cbf5e`; 038 QA-order fixes `cd1c42e1d1364c463ce58592516dd79385c5b94f`, `7a4b05160d28ba922f5b314622cbd492cbf0dc56`; 039 Owner browser history assertion `ee49281a00c9f3280176221dc9e76b7aa0f884d8`.
- **No runtime, application API, SQL migrations, canonical manifest, main branch, production environment or Agent 02 workspace was changed.** QA-only harness/test code and this report alone.

## Executive results

| Check | Result |
|---|---|
| Dynamic discovery | **71 native `tests/*.test.ts`**, **44 browser `browser-tests/*.spec.ts`** |
| Native matrix | **36/36 isolated batches; 266 tests = 261 PASS, 0 FAIL, 5 SKIP, 0 TODO** |
| Browser matrix | **22/22 isolated batches; 44 spec files, 81 Playwright cases PASS, 0 FAIL, 0 SKIP** |
| Fresh PostgreSQL 18 migration manifest through 039 | **35 applied, 0 previously applied; second invocation 0 applied, 35 checksum-validated existing** |
| Local 038 refund privilege | Generic `ozzyl_app` forged Owner function invocation denied; dedicated legitimate Owner payout PASS |
| Paid supplier return contract | 039 native & UI PASS; refund receipt RECORDED_ONLY, no cash drawer/bank auto-posting |
| Extra targeted 039 suite | **66 PASS, 0 FAIL, 0 SKIP** plus two Chrome Owner/Supplier specs PASS |
| TypeScript typecheck, React/Vite and Fastify/API build | **PASS**, both at initial and latest QA candidate |
| Operations and stock guard | **18/18** and **8/8 PASS** (additional overlapping probes, not added to native totals) |
| Task-owned QA DB/executor cleanup | PASS after each batch; source DB unchanged |

The manifest is canonical **35 files**, not 39 consecutive numbered files: historical migration numbers are intentionally nonconsecutive. All previous migration SQL remains untouched, including canonical `031_label_print_preferences.sql`. Each isolated run used a fresh random `ozzyl_r08_qa_<16-hex>` PostgreSQL 18 database and a unique dedicated cash-refund executor login. The runner refuses anything except local `127.0.0.1:55492/ozzyl_billing`, required `ozzyl_owner`/`ozzyl_app` source identities, and nonproduction mode; it creates the database via local `postgres` maintenance database and drops only its own generated DB/login in `finally`. No security guard or signup rate limit was relaxed. Heavy PG runs were **serialized**, not parallel.

## Native: all dynamically enumerated `tests/*.test.ts`

Command per pair, for every `N=1..36`; final batch is one file:

```bash
OZZYL_A01_KIND=native OZZYL_A01_START=N OZZYL_A01_END=N node --import tsx scripts/verify-agent01-039-matrix.mjs
```

| Batch | Source files | Total | PASS | FAIL | SKIP |
|---:|---|---:|---:|---:|---:|
| 1 | `a00-partial-return-preview.test.ts` + `a06-customer-financial-view.test.ts` | 5 | 5 | 0 | 0 |
| 2 | `a06-partial-return-report-integration.test.ts` + `a06-report-reconciliation.test.ts` | 2 | 2 | 0 | 0 |
| 3 | `agent02-refund-client-pg.test.ts` + `agent07-security-rls.test.ts` | 8 | 8 | 0 | 0 |
| 4 | `api.test.ts` + `app-location.test.ts` | 3 | 3 | 0 | 0 |
| 5 | `billing-discount.test.ts` + `cash-refund-payout-api.test.ts` | 21 | 21 | 0 | 0 |
| 6 | `cash-refund-payout-contract.test.ts` + `cash-shift-api.test.ts` | 5 | 5 | 0 | 0 |
| 7 | `cash-shift-reconciliation.test.ts` + `catalog-import-api.test.ts` | 8 | 8 | 0 | 0 |
| 8 | `catalog-import-csv.test.ts` + `csv.test.ts` | 11 | 11 | 0 | 0 |
| 9 | `customer-api.test.ts` + `customer-schema.test.ts` | 4 | 4 | 0 | 0 |
| 10 | `escpos-raster.test.ts` + `expense-api.test.ts` | 4 | 4 | 0 | 0 |
| 11 | `expense-security.test.ts` + `finance-integrity.test.ts` | 9 | 9 | 0 | 0 |
| 12 | `http-error-boundary.test.ts` + `invoice-counter-rls.test.ts` | 2 | 2 | 0 | 0 |
| 13 | `labels.test.ts` + `mail.test.ts` | 7 | 7 | 0 | 0 |
| 14 | `migration-manifest.test.ts` + `money.test.ts` | 7 | 7 | 0 | 0 |
| 15 | `order-delivery-api.test.ts` + `order-delivery-security.test.ts` | 6 | 6 | 0 | 0 |
| 16 | `order-full-return-api.test.ts` + `order-partial-return-api.test.ts` | 3 | 3 | 0 | 0 |
| 17 | `order-return-api.test.ts` + `order-return-guards.test.ts` | 20 | 20 | 0 | 0 |
| 18 | `order-return-schema.test.ts` + `order-stock-concurrency.test.ts` | 4 | 4 | 0 | 0 |
| 19 | `order-stock-engine.test.ts` + `platform-cursor.test.ts` | 11 | 11 | 0 | 0 |
| 20 | `pos-next-migration-collision.test.ts` + `pos-stock-guard.test.ts` | 12 | 12 | 0 | 0 |
| 21 | `print-profile.test.ts` + `product-image-client-compression.test.ts` | 6 | 6 | 0 | 0 |
| 22 | `purchase-pack-conversion.test.ts` + `purchase-receiving-quantity.test.ts` | 12 | 12 | 0 | 0 |
| 23 | `report-cashflow.test.ts` + `report-money.test.ts` | 4 | 4 | 0 | 0 |
| 24 | `report-snapshot-concurrency.test.ts` + `resend.test.ts` | 2 | 2 | 0 | 0 |
| 25 | `retail-analytics.test.ts` + `retail-audit.test.ts` | 4 | 3 | 0 | 1 |
| 26 | `retail-catalog.test.ts` + `retail-media.test.ts` | 6 | 5 | 0 | 1 |
| 27 | `retail-refund-api-integrated.test.ts` + `retail-refunds.test.ts` | 10 | 10 | 0 | 0 |
| 28 | `retail-regression.test.ts` + `retail-security.test.ts` | 4 | 2 | 0 | 2 |
| 29 | `retail-staff-restore.test.ts` + `retail-stock-alerts.test.ts` | 2 | 2 | 0 | 0 |
| 30 | `retail-tax-posting-integrated.test.ts` + `retail-tax.test.ts` | 12 | 12 | 0 | 0 |
| 31 | `return-stock-summary.test.ts` + `stock.test.ts` | 4 | 4 | 0 | 0 |
| 32 | `supplier-paid-return-api.test.ts` + `supplier-paid-return-money.test.ts` | 27 | 27 | 0 | 0 |
| 33 | `supplier-purchase-api.test.ts` + `supplier-return-credit.test.ts` | 7 | 7 | 0 | 0 |
| 34 | `tracked-checkout-state.test.ts` + `tracked-order-print-history.test.ts` | 8 | 8 | 0 | 0 |
| 35 | `void-revocation-race.test.ts` + `weighted-tracked-stock.test.ts` | 2 | 1 | 0 | 1 |
| 36 | `weighted-units.test.ts` | 4 | 4 | 0 | 0 |
| **TOTAL** | **71 unique files** | **266** | **261** | **0** | **5** |

**The five original SKIPs remain recorded** (they are not counted as PASS):
1. Batch 25: R06 real PostgreSQL audit opt-in
2. Batch 26: R02 isolated media PostgreSQL opt-in
3. Batch 28: R10 independently disposable Chrome opt-in
4. Batch 28: R10 specialized R02/R06/R09 opt-in
5. Batch 35: measured weighted-stock dedicated database opt-in

### Independently executed opt-in suites, not rewriting native SKIP

- `R10_SPECIALIZED_QA=1 npx tsx --test tests/retail-regression.test.ts`: nested R06 **3/3 PASS**, R02 **5/5 PASS**, R09 **11/11 PASS** in their own guarded disposable databases. Two unrelated outer cases remained skipped in this separate invocation.
- `R10_BROWSER_QA=1 npx tsx --test tests/retail-regression.test.ts`: the selected R10 Chrome case PASS; its three separate Playwright runs PASS (responsive checkout and mocked BLE printer/error). Other outer tests remain intentionally skipped in that separate invocation.
- `OZZYL_AGENT01_WEIGHT_ONLY=1 node --import tsx scripts/verify-weighted-stock-qa.mjs`: weighted native **14 PASS, 0 FAIL, 0 SKIP**, plus Chrome merchant weighted checkout **1 PASS**; two task-owned PG18 DBs dropped. The QA-only weighted-mode guard avoids repeating the entire already tested 71-file matrix.
- `POSNEXT04_BROWSER=1 node --import tsx scripts/verify-supplier-paid-return-039.mjs`: independent Agent 04 039 implementation acceptance **66 PASS, 0 FAIL, 0 SKIP** plus **2 Chrome cases PASS**, including new Owner paid-return lifecycle, purchase receiving, the 038 privileged refund test and supplier security.

These are additional coverage, **not added to 266 / 81 full matrix totals**.

## Browser: all dynamically enumerated `browser-tests/*.spec.ts`

Each invocation used one random local PG18 database, created/dropped a dedicated refund executor and invoked Playwright with only two sorted specs, a distinct output directory, and intact application rate limits:

```bash
OZZYL_A01_KIND=browser OZZYL_A01_START=N OZZYL_A01_END=N node --import tsx scripts/verify-agent01-039-matrix.mjs
```

| Batch | Spec files | Playwright cases | PASS | FAIL | SKIP |
|---:|---|---:|---:|---:|---:|
| 1 | `authenticated-app-routing.spec.ts` + `barcode-roundtrip.spec.ts` | 2 | 2 | 0 | 0 |
| 2 | `billing-compact-onboarding.spec.ts` + `billing-entry-grid.spec.ts` | 2 | 2 | 0 | 0 |
| 3 | `billing.spec.ts` + `bluetooth-printer.spec.ts` | 4 | 4 | 0 | 0 |
| 4 | `cash-shift.spec.ts` + `catalog-import.spec.ts` | 2 | 2 | 0 | 0 |
| 5 | `catalog-print.spec.ts` + `customers.spec.ts` | 2 | 2 | 0 | 0 |
| 6 | `dashboard-settings-layout.spec.ts` + `discount-print.spec.ts` | 2 | 2 | 0 | 0 |
| 7 | `expense-live-integration.spec.ts` + `expense-ui.spec.ts` | 7 | 7 | 0 | 0 |
| 8 | `google-auth.spec.ts` + `google-signup-success.spec.ts` | 2 | 2 | 0 | 0 |
| 9 | `hardware-self-test.spec.ts` + `identity.spec.ts` | 3 | 3 | 0 | 0 |
| 10 | `invoice-premium.spec.ts` + `invoice-studio.spec.ts` | 3 | 3 | 0 | 0 |
| 11 | `landing.spec.ts` + `password-eye.spec.ts` | 4 | 4 | 0 | 0 |
| 12 | `platform-only.spec.ts` + `platform.spec.ts` | 2 | 2 | 0 | 0 |
| 13 | `pos-flow-responsive-audit.spec.ts` + `pos-thermal-polish.spec.ts` | 3 | 3 | 0 | 0 |
| 14 | `product-image-webp-ui.spec.ts` + `refund-ux.spec.ts` | 23 | 23 | 0 | 0 |
| 15 | `retail-integrated.spec.ts` + `retail-pos-ux.spec.ts` | 4 | 4 | 0 | 0 |
| 16 | `retail-refund-integration.spec.ts` + `retail-ux-cost-staff-delivery.spec.ts` | 3 | 3 | 0 | 0 |
| 17 | `social-preview.spec.ts` + `stock-labels.spec.ts` | 2 | 2 | 0 | 0 |
| 18 | `subscription-notice.spec.ts` + `supplier-paid-return.spec.ts` | 2 | 2 | 0 | 0 |
| 19 | `supplier-purchases.spec.ts` + `tracked-orders-flow.spec.ts` | 3 | 3 | 0 | 0 |
| 20 | `tracked-orders-print-default.spec.ts` + `tracked-orders-qa.spec.ts` | 2 | 2 | 0 | 0 |
| 21 | `tracked-orders-role-qa.spec.ts` + `walkin-customer.spec.ts` | 2 | 2 | 0 | 0 |
| 22 | `weighted-csv-import.spec.ts` + `weighted-stock.spec.ts` | 2 | 2 | 0 | 0 |
| **TOTAL** | **44 spec files** | **81** | **81** | **0** | **0** |

Browser batch 18 was run again after a **QA-only** expansion of `supplier-paid-return.spec.ts`. The final test additionally asserts the visible disclosure that supplier refund evidence **does not automatically credit bank/cash drawer**, and checks **refresh → back → forward** navigation and that `refundDueMinor` is preserved. **2/2 batch 18 PASS** after the addition.

## Supplier 039 Owner end-to-end financial assertions

The live local browser test creates an Owner, catalog product, Supplier, purchase draft, confirms and receives it into stock, records a partial Supplier payment, returns defective stock, acknowledges a Credit Note and manually records a partial supplier refund. The actual verified browser/API example (all values in poisha) is:

| Evidence | Value |
|---|---:|
| Original Supplier AP | 100000 |
| Existing paid Supplier amount | 60000 |
| Physical returned credit | 50000 |
| Offset against previously unpaid AP | 40000 |
| New Supplier refund claim | 10000 |
| Manually recorded partial Supplier refund receipt | 4000 |
| Refund receivable still outstanding | **6000** |
| Supplier AP still due after return | **0** |

In the independent native case, a 10000 original / 7500 paid / 4000 return correctly splits **2500 AP offset + 1500 refund receivable**. It also checks identical-idempotency-key concurrency (201/200), modified body 409, Owner-only permissions, cashier 403, foreign-tenant 404, RLS, immutable credit-note/receipt, concurrent over-receipt denial and full-paid returns.

**NO cash/bank money invented:** Supplier refund receipt is `recordedOnly:true`, `bankPosted:false`, `drawerPosted:false`, not a new invoice payment or Expense; native synthetic DB checks `cash_drawer_events=0`, `invoice_payments=0`, `expenses=0` for the return test shop. Browser checks no active Cash Shift, the explicit non-posting disclaimer and the preserved claim after navigation. This is a recorded accounting note, **not verified bank settlement**.

**038 security regression:** `tests/cash-refund-payout-api.test.ts` verifies a generic `ozzyl_app` role with a forged Owner UUID / caller-writable GUC cannot invoke the privileged cash refund payout, while an authenticated Owner through the dedicated executor can create exactly one eligible physical refund event. Cashier denial, tenant scope, immutable drawer evidence, rollback, close/race serialization, source validation and idempotency are covered; **PASS**. This is a scoped synthetic QA result, not independent production authorization.

## Difference with Agent 04 domain-only calculation contract — REVIEW ITEM

Separately inspected `task/pos-agent04-supplier-domain-logic-20261110` at **`38301bb6b840ecabdcc4c670779ca259e8077bdd`**. No source or tests from that branch were cherry-picked, merged or applied to runtime.

- That branch uses `shared/supplier-paid-return-allocation.ts` with an **aggregate** `planSupplierPaidReturnAllocation` contract incorporating original, paid, prior AP offsets, prior receivables, prior recorded refund receipts, cumulative physical credit and return-line quantities/cost. It explicitly rejects `creditedTotal > original`, `refundReceivable > paid`, inconsistent `AP offset + receivables != credited`, `refundReceived > receivable`, nonzero AP due coexisting with a previously created refund receivable, and a return line cost beyond its payable. Its separate `tests/supplier-paid-return-allocation.test.ts` has **32 named tests**, including exhaustive bounded property-like loops.
- Frozen 039 instead uses `shared/supplier-paid-return.ts` with two **smaller** helpers, `splitSupplierReturnCredit` and `remainingSupplierRefund`; `tests/supplier-paid-return-money.test.ts` has **15 direct unit cases**. Cumulative received-line rounding is handled by the existing `shared/supplier-return-credit.ts`; additional invariants are enforced in the Fastify purchase transaction, 039 SQL triggers/FKs and the new PostgreSQL API adversarial suite.
- **Therefore the two helper interfaces and test contracts are not identical.** Passing 039 SQL/API integration tests does not prove that the domain-only pure helper is semantically interchangeable in every malformed historical-data state. Agent 00 should explicitly reconcile the stronger pure-function invariants against DB-trigger/route enforcement before accepting any future merge; no silent integration was performed.

This is **a coordinator parity-review item**, not evidence of an observed failed valid 039 transaction. Do not claim equivalent domain coverage without an independent comparison.

## Initial failures, reproducibility and evidence retention

**Two initial native batch failures were recorded before QA-only test corrections.** They are not rewritten into first-run PASS:

1. **Batch 6, initial 1 FAIL:** `tests/cash-refund-payout-contract.test.ts` assumed that `038_physical_cash_refund_evidence.sql` must always be the **last manifest entry**. With legitimate forward migration 039, the assertion read 039 instead of 038. **QA fixture-only fix:** locate 038 explicitly and require its predecessor 037 and forward 039, preserving the original privileged access/RLS assertions. Initial raw log: `/data/pos/agent01-039-qa-evidence/039-native-5-6-batch-6.log`; rerun `OZZYL_A01_KIND=native OZZYL_A01_START=6 OZZYL_A01_END=6 node --import tsx scripts/verify-agent01-039-matrix.mjs` → **5/5 PASS**.
2. **Batch 20, initial 2 FAIL:** `tests/pos-next-migration-collision.test.ts` hardcoded a relative end-slice of canonical 031–037, which no longer identified those migrations after 038/039; its supposedly corrupt prefix fixture omitted no migration in the new manifest, so `assertMigrationPrefix` correctly did not throw. **QA fixture-only fix:** locate 031 by filename, verify exact ordered 031–039 chain and construct a genuinely missing 036 / present 037 ledger gap. Initial raw log: `/data/pos/agent01-039-qa-evidence/039-native-19-20-batch-20.log`; rerun batch 20 → **12/12 PASS**.

Classification: **stale QA assertions due to additive migrations**, not a proven product bug. No manifest, SQL or production application edits. Both original failure logs and passing follow-up logs retained locally in the **task-owned** `/data/pos/agent01-039-qa-evidence/` directory. The complete initial native attempt set is **not** claimed to have zero failures; zero final FAIL refers only to corrected QA candidate reruns.

**Mailpit/browser transient:** no recurrence in 039 matrix, so there is **no 039 browser failure screenshot or trace to claim**. The task QA runner writes full text logs per native/browser batch to the same task-owned evidence folder, and copies Playwright `test-results` screenshots/traces there if a browser child fails. Existing older transient evidence from other SHAs is not reused as 039 evidence.

## Independent release and handoff boundary

No production-copy historical-data upgrade/recovery or encrypted full PostgreSQL + private media restore was certified by these disposable synthetic runs. No physical merchant printer/scanner/cash drawer hardware UAT was performed. The 039 split/receivable behavior depends on coordinator review of the domain-only contract differences described above. A00 controls integration/refreeze; the independent reviewer controls release acceptance.

**Status: READY_FOR_COORDINATOR_REVIEW, NOT RELEASE GO.** Do not merge main, deploy, or change any production/shared QA database based on this report alone.
