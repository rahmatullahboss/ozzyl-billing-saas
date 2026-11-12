# Ozzyl Billing — SEC01 Cashier / Foreign Shop Owner-only Payout Denial

**Date:** 12 November 2026 (Asia/Dhaka)
**Status:** Software QA PASS. Owner-confirmed printing and repeated barcode scanning are DONE and explicitly out of scope.

## Exact current source and scope

Source baseline: GitHub main `8f7808eda58e4f558d0eff8b6aa07cadffc3c175`. The running G11Owner production app was separately observed healthy. This change modifies *only* test-only synthetic browser session setup, a Cash Shift browser QA assertion, test guard and this evidence doc. No finance API behavior, authentication implementation, SQL migration, hardware, stock, invoice, receipts, payment provider, user roles or production runtime changed.

## Why this was needed

The existing Cash Shift real-browser test successfully verified Owner opening/closing a drawer and physical-payout accounting, while API-native tests independently checked Cashier and foreign-shop access denial. To close the **software** SEC01 gap between these suites, add an authenticated browser/API journey using actual Fastify session cookies and two differently authorized shop actors *in the same disposable QA instance*.

## New browser acceptance

`browser-tests/helpers/disposable-owner-session.ts` gained `createDisposableAccessTestSessions(shopId)`. Only after strict non-production / `OZZYL_INTEGRATION_QA=1` checks and verification that **both** database connection strings point to the **same randomly generated localhost `127.0.0.1:55492/ozzyl_r08_qa_[16 hex]`** database does it create synthetic QA-only users: a **CASHIER** in shop A and an unrelated **OWNER** in newly created shop B. The short-lived sessions use existing hashed tokens; raw tokens are not printed or sent to production. All inserts occur in one transaction with rollback on failure; the disposable QA database and executor account are cleaned by the trusted runner.

`browser-tests/cash-shift.spec.ts` now verifies on the same real local Fastify server:
- Cashier in A **GET /cash-refunds/physical-status → 403**.
- Foreign owner in B calling A **GET status → 403**.
- Cashier in A attempting A's **POST /cash-shifts/:id/refund-payouts → 403**.
- Foreign owner in B attempting A's payout **POST → 403**.
- Foreign owner in B reading A's shift from shop B **GET → 404**.
- The legitimate shop A Owner sees the recorded-only refund **not physically disbursed**, and the existing workflow subsequently confirms cash payout exactly once and closes/recovers the drawer with variance 0.

No real funds, customer records or production authentication controls were touched.

## QA results

- `POSNEXT03_BROWSER=1 npx tsx scripts/verify-purchase-receiving-qa.mjs` — **52 native/API PASS, 0 FAIL, 2 environment-gated SKIP; 1/1 Chromium PASS**, including the new SEC01 denial assertions and existing counted close.
- `npx tsx scripts/verify-supplier-paid-return-039.mjs` — **66/66 PASS**, independent supplier return and cross-shop security suite.
- `npm run typecheck` — PASS.
- `node --test tests/issue11-disposable-owner-browser-guard.test.mjs` — source guard tests include new SEC01 fail-closed setup.
- Each isolated QA runner creates PostgreSQL 18 from canonical migrations with replay 0, then cleans its own disposable database and executor role. No production DB access, real payout or API transaction was performed.

## Acceptance boundary

The user directly confirmed **all intended printing, PDF barcode and repeated-scanning behavior works**. Those workflows are **OWNER_ACCEPTED/DONE**; this SEC01 test is the next separate task. Do not reopen printing as a blocker.

This is **software** finance/auth acceptance with synthetic actors. It is not an independent production permission audit or actual merchant cash count. The production G11Auth ACL audit remains subject to the dedicated non-CI protected procedure. Any financial payout in a real merchant account must correspond to actual money handed out; this test does not authorize such action. Issue #11 remains a finance/access tracking record only.
