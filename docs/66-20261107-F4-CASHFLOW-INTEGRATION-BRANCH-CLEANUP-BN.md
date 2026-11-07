# Ozzyl Billing — F4 Recorded Cashflow Reconciliation and Branch Review

**Date:** 2026-11-07 (Asia/Dhaka). **Scope:** Reconcile isolated legacy F4 candidate `f90378a` against current `main` after production release `a512738`. Fastify/React/PostgreSQL monolith preserved.

## Difference assessment

The older candidate `fix/ozzyl-f4-cashflow-20261106` created two SQL queries and returned a separate `recordedFlow` object. Current production code already has payment-received-date `byPayment`, refund-recorded-date `byRefundMethod` and `refundRecordedMinor`, plus owner-only read-only `REPEATABLE READ` snapshots. Cherry-picking the old candidate would duplicate reads and risk replacing newer report authorization, precision and snapshot fixes.

Instead, the current integration adds `src/report-cashflow.ts` containing **pure, exact-integer, fail-closed** derivation of `recordedFlow` from the same already-executed SQL rows. It reuses the existing checked `reportMinor` converter, validates grouped totals, and adds **zero new SQL calls, migrations, finance writes or ledger**. The existing report response fields are untouched. The compact owner report displays recorded refund and net recorded flow under the payment-method mix, and explicitly says neither is bank-verified balance or profit.

## Behavioral invariants

1. Recorded collections use the existing payment received_on date, falling back to invoice creation date in Bangladesh for legacy NULL received_on. Original inflows remain visible when a bill is later refunded.
2. Recorded refunds use their own `recorded_at` date, not the original sale date; a day with refund but no collection may have negative net.
3. No conversion from refund evidence into a real bank/mobile reversal, tax liability, cash on hand or profit. Void is not a refund.
4. Same tenant and Owner-only report access, explicit per-shop SQL and single read-only RR snapshot as current main. Cashier report remains 403.
5. The new field is additive and guards invalid, mismatched or unsafe large amounts instead of returning silently rounded data.

## Candidate QA performed

- `npx tsx --test tests/report-cashflow.test.ts`: **3 PASS** (normal/net negative, empty/refund-only days, mismatch and overflow).
- `npx tsx scripts/verify-retail-qa.ts`: disposable PostgreSQL migrations twice; **106 PASS, 0 FAIL, 4 gated SKIP**; local isolated restore 22 tables/17 forced-RLS checks PASS. HTTP refund integrated test now checks same-day net and cross-date negative/positive recorded flow, including original collection retention.
- `OZZYL_RETAIL_BROWSER_QA=ux npx tsx scripts/verify-retail-qa.ts`: **5/5 Chrome PASS**, including new on-screen owner refund/net amounts. Isolated PostgreSQL catalog 1/1 and restore PASS.
- `npm run qa:retail:specialized`: R02 media 4/4, R06 audit 3/3, R09 QA-only tax 1/1 PASS. Tax activation not changed.
- `npm run build` and `npm run test:ops` PASS (18/18 ops); existing 622 kB Vite client chunk warning remains. Scope excludes physical printer/merchant production UAT.

## Branch disposition — merge safety, not blind history merging

At the earlier audit, 30 legacy branch tips were not ancestors of `main`. Patch-id-equivalent category, stock, refund, credit, watchdog and parts of visual branding are already represented in canonical main; merging their entire old histories would risk duplicates or regressions. Older QA and R11 independent review branch documentation is historical, not a new runnable release candidate. The Hono/Workers migration and platform MFA draft are deliberately **on hold**; they are not approved Fastify replacement or Billing MVP requirements.

- `fix/ozzyl-f4-cashflow-20261106` is **superseded by the scoped F4 integration** (same semantics plus single-query reuse and current read-only snapshot); do not cherry-pick its original commit.
- Don't delete/force-merge branch tips or checked-out worktrees belonging to active agents. In particular preserve all modified/untracked `docs/visual-evidence` files in the shared main checkout; they must first be committed or explicitly discarded by their own author.
- No unrelated project Docker prune, PostgreSQL volume removal, backup deletion, R2 object removal or credential changes are authorized as 'cleanup'.
- This source candidate is not a live deployment claim. Release requires exact-current-main integration, fresh backup with R2 checksum and isolated restore, preserved image rollback, same-compiled-code app roll, health and post-backup verification.

## Remaining real product work

Paid tracked-order returns/refunds and tax-on-credit are intentionally refused by current safety fences. Hardware 58/80mm printer/scanner, authenticated merchant operational UAT, genuine nonempty production photo+metadata restore and PITR/RTO remain open. F3 full concurrent posting/void/payment/refund response evidence, F5–F9 deeper invariants and hardening remain explicit backlog, not hidden as merge completion.

**Post-review outcome:** The scoped F4 integration was merged into `main` at `f174891`, released as a new app-only Docker image, and passed fresh pre/post encrypted R2 restore plus live application health checks. This document's earlier candidate status is historical; see [full production evidence 67](67-20261107-F4-CASHFLOW-PRODUCTION-RELEASE-BN.md). The original F4 branch remains archived/superseded, not force-merged or deleted.
