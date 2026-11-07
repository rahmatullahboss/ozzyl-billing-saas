# Agent 06 — Report, Customer History, Cash Movement & Receipt Reconciliation

**Date:** 2026-11-07 (Asia/Dhaka)
**Repository:** `/data/pos/ozzyl-billing-saas`; checked out release-candidate worktree `/data/pos/ozzyl-billing-golive-rc-20261107`
**Exclusive Agent 06 worktree:** `/data/pos/ozzyl-billing-golive-a06-20261107`
**Branch:** `agent/a06-report-reconciliation-20261107`
**Base RC commit:** `816afcd` (`chore/lean-golive-rc-20261107`).
**Scope:** report/CSV, customer statements and receipt reads only. No Agent 01/02 refund/stock/order mutations, SQL migrations, main merge or production deploy. No real merchant data touched.

## Corrected behavior

1. **Date-event reconciliation:** The original `/reports/export.csv` is deliberately an **invoice issue-date** snapshot, not a cash event export. A new, owner-only `/reports/events.csv?from=YYYY-MM-DD&to=YYYY-MM-DD` lists the underlying immutable **collection-date** events, **refund-recorded-date** events, actual **expense payment dates**, and distinct **noncash credit adjustment** events. The four poisha fields are separate so a recorded full tracked return cannot be counted as two cash refunds. Dates are Asia/Dhaka and original payment rows persist after later refund/void. Large PostgreSQL BIGINT values remain exact decimal strings. The export has 10,000-event fail-closed cap, safe spreadsheet escaping, owner membership recheck within one read-only repeatable-read snapshot, and no-cache headers. Its refund flag explicitly means no external provider reversal by this application. The existing sale-date CSV remains backward compatible.
2. **Customer payment history:** Owner-only customer detail now includes latest 100 immutable collections, refund-recorded entries and noncash credit events with invoice number, event date, method, exact amount and semantics; status visibility and current outstanding balance remain the original live `POSTED` snapshot policy. The UI distinguishes current active-invoice collections from historical original receipts for refunded/voided invoices. No cashier history access.
3. **Receipt safety:** Existing ordinary receipt multi-query read is now `REPEATABLE READ READ ONLY`; invoice status/refund record/payment rows share the same transaction snapshot even if a refund commits while receipt is being read.
4. **Calendar validation:** Report date window now rejects rollover dates such as 2026-02-30 with **422** instead of exposing a PostgreSQL date error / 500.

## Independent test evidence

| Exact command (Agent 06 worktree) | Actual result | Scope |
| --- | --- | --- |
| `npx tsx scripts/verify-retail-qa.ts` | **131 PASS / 0 FAIL / 4 SKIP** (135), exit 0 | Random disposable local database `ozzyl_r08_qa_<random>`, PostgreSQL at 127.0.0.1:55492, created/dropped by script; fresh 21-migration manifest then idempotent replay; refund/stock/dues, two shops, Owner/Cashier, direct FORCE-RLS cross-shop check, source-level native API. A06 added one integrated test. |
| `OZZYL_RETAIL_BROWSER_QA=ux npx tsx scripts/verify-retail-qa.ts` | **5/5 Chrome E2E PASS**, 1/1 scoped R01 test PASS, exit 0 | Real local API/browser with disposable PG; Customer history/checkout, refund receipt, reports, mobile, stock; Chrome screenshots are not human UAT. |
| `npm run typecheck` | **PASS**, 0 TS errors | Full application TypeScript. |
| `npm run build` | **PASS** | Frontend Vite and Fastify esbuild. Existing 500-kB chunk warning remains. |
| `npm run test:ops` | **18/18 PASS** | Watchdog/backup safety unit tests only. |
| `npx tsx --test tests/report-cashflow.test.ts tests/report-money.test.ts` | **4/4 PASS** | Exact integer arithmetic / mismatch fail-closed. |

The new A06 native API test covers D1 invoice issue/collection and D2 refund recording; refund outflow on D2 while the original D1 receipt remains in the event CSV; distinct D2 expense payment; customer latest history; tenant and cashier 403; read-only receipt snapshot; same-key concurrent tracked return exactly once; credit and refund separately; VOIDED original payment retained; invalid date 422; **2,000,000,000,000 poisha** preserved in API and export; and concurrent tracked return versus owner report **consistent pre- or post-transaction snapshot**. Reconciliation test data were generated in the random disposable PostgreSQL instance only. Previous optional specialist SKIPs are **not** PASS.

Additional disposable QA restore result: **28 table fingerprints**, **22 FORCE-RLS** relations, synthetic expense balance integrity PASS. This **is not** a restored encrypted production database, media restore, R2 backup, bank reconciliation or live UAT.

One development run had a **test fixture** `PRODUCT_IDENTITY_MISMATCH 422` because the test's product name differed from its order-line description, then the 90-second suite runner timeout. The fixture name was corrected without weakening backend validation; final full suite re-ran and passed as stated above. Do not count the failed development run as production evidence.

## Unresolved / coordinator handoff

- **P0 Release scope/Agent01-02:** partially-paid / partially delivered tracked returns, partial credit/refund and physical restock were not implemented by Agent 06; current RC correctly rejects unsupported flows. Must integrate A01/A02 final result or explicitly limit release scope.
- **F3/Concurrency:** One concurrent HTTP report-vs-return pair and same-key retries passed; deliberate forced commit interleaving has NOT been demonstrated. The wider commit-unknown/lock-timeout/adversarial performance matrix and final SHA post-integration recheck remain A00/A03/A04 work.
- **F4/F5:** The sales report's `recordedFlow` is `collection - refund`; expenses are a **separate** event outflow in the CSV and Expense report. This is **not** an actual bank balance, nor evidence of external refund settlement. Full independent immutable DB ledger/fingerprint certification on a freshly restored production copy is outstanding.
- **F8/Live:** Ownership/RLS local tests passed. Actual authorized production-shop UAT, physical printing, final production backup + R2 media and independently verified restore, rollback proof and release GO are **not done**.
- **A00:** Review/cherry-pick this **independent Agent06 worktree** after A01/A02 integration; resolve any overlapping `src/app.ts` or customer UI change explicitly rather than blind merge; rerun the full native/Chrome QA and frozen-SHA gates; only A00 may merge/deploy.

**Agent 06 decision:** Assigned report-date/export and customer-history issues are corrected and independently local-tested. **LOCAL REPORTING PASS, PRODUCTION GO NOT CERTIFIED**. No main merge, no push, no production deploy.
