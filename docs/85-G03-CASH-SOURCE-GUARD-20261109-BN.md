# G03 Cash Drawer Evidence Guard (036) — Disposable PostgreSQL QA

Date: 2026-11-09 Asia/Dhaka
Branch: `task/pos-g03-evidence-guard-20261109`
Parent: `integration/pos-g03-auth-routing-20261109` @ `89680cc`
Latest integrated main: `8841250cd6a0236bd39f7624d34a0925638ebfaa`

## Risk and change
Original G03 candidate had application-level rules to include only CASH invoice payments in the cash drawer. A privileged DB insertion could still attempt to attribute a manual bank payment, wrong cashier, forged amount or recorded-only refund to a drawer. Production cash closing must not accept any such false source evidence.

Additive migration `036_cash_drawer_source_guard.sql` (no modification to 035):
- Before `CASH_SALE` or `CASH_COLLECTION`, enforce source `invoice_payments.method='CASH'`, exact `amount_minor`, and identity of receiver (`received_by` when present, otherwise original invoice cashier).
- Distinguish immediate non-tracked invoice CASH_SALE from tracked order CASH_COLLECTION using canonical `invoices.tracked_order`. Both source records must be in the same shop, already enforced by composite FKs and RLS.
- For `CASH_TOPUP` and `CASH_PAID_OUT`, require the original event actor to be an active OWNER of the same shop. This protects against a direct DB record mistakenly attributed to a cashier.
- Fail closed on `CASH_REFUND`: existing refund records are recorded-only and are not evidence that a specific cashier physically disbursed money. Future refund posting must have a separately certified, truly sourced, exactly-once drawer outflow, not a fabricated negative payment.
- Original payment rows remain immutable; no bank book or expense postings are created. Existing 035 close/finality triggers and one-source-payment unique index remain.

## Regression
`tests/cash-shift-api.test.ts` directly tries to insert a bank payment as cash, a wrong amount for a real cash payment, a cash payment attributed to the wrong cashier, a recorded-only refund and an unauthorized cashier top-up. These must all fail even when using the local QA database's owner connection. Legitimate immediate CASH, tracked CASH receipts, owner adjustments and shift close must still succeed.

## Evidence and release
Exact source/QA evidence is recorded by a subsequent branch commit and the `node --import tsx scripts/verify-purchase-receiving-qa.mjs` disposable PostgreSQL runner. Do not treat this document as certification of a live release.

## Confirmed local test runs before commit (exact commit SHA to be finalized)
- Fresh disposable PostgreSQL migration: **32 applied, 0 skipped**; replay **0 applied, 32 skipped**; database removed after QA.
- `node --import tsx scripts/verify-purchase-receiving-qa.mjs`: **27/27 PASS, 0 FAIL, 0 SKIP**; tested the new negative direct-DB insert checks for bank-as-cash, wrong amount, wrong cashier, recorded-only refund and non-owner Cash In while preserving valid cash sale/collection.
- `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts`: **PASS**; TypeScript, stock guard 8/8, operations 18/18, full Vite/API build.
- Browser batches 1 (authenticated URL) and 4 (Cash Shift): **4/4 spec files PASS** against separate disposable databases.
- Parent integrated branch's earlier selected browser batches 18,20,21 also PASS; these were before migration 036 and do not certify full final-browser matrix.

**Still required:** independent finance/security review, all regression suites, restored-production data migration, R2 DB+private-media backup and restore, physical till merchant UAT. No main merge or production deployment should follow from this isolated QA alone.

## Final post-commit verification (exact source SHA)
The full source under test was `6a72d0bdf2fca85d441fa78129bba9be776a066b`:
- Disposable PostgreSQL 18: **32/32 migrations applied, 32/32 replay skipped**; **27/27 QA PASS**, 0 fail/skip.
- Isolated core stage: PASS (TypeScript, production build, 8/8 stock safety, 18/18 operations).
- Isolated browser batches **1,4,18,20,21** on exact code: **10/10 spec files PASS** (auth routing, cash shift, supplier, walk-in, tracked order and companion regression cases).
- The browser suite has more files than these five batches; the full matrix and independent finance/security and restored-production release gates are **NOT** certified.
- No production schema, main branch or live merchant records changed by this work.
