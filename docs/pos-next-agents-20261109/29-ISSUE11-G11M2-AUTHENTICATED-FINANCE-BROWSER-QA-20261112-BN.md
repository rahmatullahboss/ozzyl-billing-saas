# Issue #11 — G11M2 Cash Drawer and Supplier Return authenticated browser QA

**Date:** 12 November 2026 (Asia/Dhaka)
**QA source:** `74f4b884797a8a09e4c5418f518c9a6efa04b1a7` (the G11M2 source checked out from GitHub main).
**Scope:** Browser QA infrastructure only, NO production money movement, SQL migration, authentication business logic or runtime change.

## Why prior browser tests failed

The existing Cash Shift, Supplier Paid Return and Supplier Purchases browser specs created a new shop by calling public `/signup` and expected a local Mailpit verification email. On the G11M2/Auth064 source, public signup is intentionally **fail-closed**. The tests consequently stopped at `No verify email reached local Mailpit`, before exercising the finance workflows. This is not evidence of an accounting bug, nor should a test bypass the Auth064 production security policy.

## Safe fix — isolated browser fixture

Reuse the exact **test-only synthetic Owner/session** pattern already used by the existing PG18 API suites: `browser-tests/helpers/disposable-owner-session.ts` now seeds a verified synthetic user, active shop, Owner membership and time-limited hashed session **only inside the randomly generated local PostgreSQL QA database**.

Hard guards require `OZZYL_INTEGRATION_QA=1`, non-production config, explicit `127.0.0.1:55492` and exact `/ozzyl_r08_qa_[16 hex]` database, matching owner/app database, and a local loopback browser origin. It refuses production/shared database paths. The fixture uses the browser's normal `ozzyl_session` cookie and the existing server actor/Shop Actor checks. No application auth writer, login route, role privilege, captcha, paid transaction or signup flag was modified. It is an **isolated QA fixture**, not a login flow certification. All synthetic rows disappear when the dedicated runner drops its disposable database.

The three legacy browser tests now start from this seeded authenticated fixture instead of public signup. Other signup/auth-specific tests are not changed, and the security fail-closed policy remains in place. Test-only fixture guard regression: `tests/issue11-disposable-owner-browser-guard.test.mjs`.

## Exact source tests

- `POSNEXT03_BROWSER=1 npx tsx scripts/verify-purchase-receiving-qa.mjs`: PG18 native/API **52 PASS / 0 FAIL / 2 SKIP**, actual Chromium Cash Shift **1/1 PASS**; opening cash, cash-only amounts (bank record not counted as cash), movement, recorded-only refund, Owner-confirmed physical cash payout and counted close snapshot.
- `POSNEXT04_BROWSER=1 POSNEXT04_BROWSER_SPEC=paid npx tsx scripts/verify-supplier-paid-return-039.mjs`: PG18 native/API **66/66 PASS**, actual Chromium paid-return **1/1 PASS**; partial-paid return, supplier AP offset, credit note, refund receivable/recorded only and no automatic drawer or bank credit.
- `POSNEXT04_BROWSER=1 POSNEXT04_BROWSER_SPEC=purchases npx tsx scripts/verify-supplier-paid-return-039.mjs`: PG18 native/API **66/66 PASS**, actual Chromium purchase/receiving/stock/return **1/1 PASS**.
- Fixture guard static tests **3/3 PASS**; TypeScript and Fastify/Vite build PASS; operations tests **18/18 PASS**; CP88 local safety tests **15/15 PASS**.
- Every native/browser run created a separate disposable PostgreSQL 18 database and dedicated refund executor, verified source migrations and replay, and printed cleanup PASS.

## Acceptance limitations

No real merchant money, card provider settlement, bank payout, real cash drawer, physical refund or supplier transfer was performed. The synthetic Owner was created only in disposable PostgreSQL, not via real Auth064 login; real Owner/Cashier/operator interaction in production remains **SEC01 pending**.

The owner has separately confirmed the barcode generated in PDF, physically printed, is correctly decoded by a real scanner. This is a scoped barcode-flow Owner PASS, not all physical HW04/HW05 model/size/camera/QR/idempotency sign-off.

**Issue #11 remains OPEN for physical HW01–HW06, CASH01–CASH04, SUP01–SUP03, SEC01 evidence**, including real POS58/POS80 Bengali receipt/cutter/reconnect and independent cash count/witness. Browser QA fixture fixes require no Docker restart or schema migration. Do not claim this test-only merge constitutes live deployment or physical-money acceptance.
