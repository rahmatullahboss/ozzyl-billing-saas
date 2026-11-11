# Ozzyl Billing Issue #11 — Cash Drawer ও Supplier Return local QA checkpoint

**Date (Asia/Dhaka):** ১২ নভেম্বর ২০২৬। **Scope:** Existing POSNEXT 038–039 production-compatible finance workflows; regression/evidence only, no financial feature change.

## Verified source and isolation

- Base source: GitHub `main` `dbd491c6d6571153bff9f34fdb03a20f05e46ec8` before this QA-only change.
- No production DB, merchant, bank/provider, financial ledger, Docker image, R2 object, migration file or app business logic was changed.
- Existing scripts `verify-purchase-receiving-qa.mjs` and `verify-supplier-paid-return-039.mjs` each require dedicated localhost PostgreSQL 18 (127.0.0.1:55492) and create/dispose a random isolated database and temporary refund executor login.
- Migration on disposable DB: all 51 canonical source migrations applied once; second run zero applied; production continues at its own independently checked 039 boundary.
- Existing source money/idempotency/auth/FORCE RLS protections remain unchanged.

## Cash Drawer acceptance — software QA

- Command: `POSNEXT03_BROWSER=1 npx tsx scripts/verify-purchase-receiving-qa.mjs`
- Native/API: **52 PASS, 0 FAIL, 2 SKIP** (environment-gated cases not represented as PASS).
- Chromium: `browser-tests/cash-shift.spec.ts` **1 PASS, 0 FAIL**.
- Covers shift opening, counted cash, CASH-only sale allocation excluding manual bank, top-up, ordinary payout, recorded-only refund with no immediate cash debit, Owner-confirmed physical payout once, closure variance, and tenant/role protections.
- Browser test names were updated to recognize current Bangla/English labels. Production Cash Shift implementation was **not** altered.

## Supplier Return acceptance — software QA

- `POSNEXT04_BROWSER=1 POSNEXT04_BROWSER_SPEC=paid npx tsx scripts/verify-supplier-paid-return-039.mjs`: Native/API **66 PASS, 0 FAIL, 0 SKIP**; `supplier-paid-return.spec.ts` Chromium **1 PASS**.
- `POSNEXT04_BROWSER=1 POSNEXT04_BROWSER_SPEC=purchases npx tsx scripts/verify-supplier-paid-return-039.mjs`: Native/API **66 PASS, 0 FAIL, 0 SKIP**; `supplier-purchases.spec.ts` Chromium **1 PASS**.
- The runner now supports a strict allowlisted one-file scope (`paid` / `purchases`) to keep isolated browser suites inside local execution time limits; the old `all` behavior remains the default and no external arbitrary test path is accepted.
- Covers purchase draft → confirm → actual receipt → supplier payable → partial-paid physical return → AP offset and supplier refund receivable → credit note → manual refund receipt; unchanged ledger on reload/history, no automatic Bank/Cash Drawer credit, and exact poisha arithmetic.
- Stale pre-translation browser test labels were synchronized with existing current BN/EN UI; no accounting formulas or payment service changed.

## Release and owner hardware boundary

**SOFTWARE QA PASS; PHYSICAL MERCHANT UAT REMAINS OPEN.** The automated browser tests use synthetic merchants/invoices and cannot establish that actual money changed hands, a real drawer was counted, or physical printer/scanner/paper tests passed.

The owner separately reported successful PDF barcode printing and physical scanning, and that evidence is recorded on GitHub Issue #11. Other HW01–HW06, CASH01–CASH04, SUP01–SUP03, SEC01 case requirements must be independently witnessed and redacted before signing.

The installed production app already runs POSNEXT 039. Source QA/test-only changes do not require a Docker restart; there is **no new deploy** from this checkpoint. The newer canonical `040–055` source migration and Docker release remain subject to CP89's exact-SHA recovery, witness evidence and signed rollback/release gate. Do not mark a code merge as a deployment.

## Local cleanup

All successful isolated Cash and Supplier QA runs printed disposable database + temporary refund executor cleanup PASS. An earlier timed-out test left one task-owned `ozzyl_r08_qa_*` database; after confirming the dedicated QA localhost/role, exact database identity and zero active sessions, that orphan was removed. No production database, other agent QA database or customer records were modified.
