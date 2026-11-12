# Issue #11 — HW05 actual Billing Cart scanner repeat, Auth064-safe local QA

**Date:** 12 November 2026 (Asia/Dhaka)
**Owner:** A00 Ozzyl Billing integration. **QA only:** no customer sales, payment, stock commit, production credentials, Docker rollout or schema change.

## Current production observation

The previously staged HW05 UI fix at source `33e47e0b2b80e6e769c1738569e2840a0394d72f` is now included in the **running G11Owner** checkout `8da2013d5b49895d9f3682a0248b01c1f0703b01`. The actual running Docker Vite asset `index-DrThWw7B.js` contains the new `device.repeated` message; this is compiled **live code**, not merely a source merge. Running app container healthy, `/api/ready` HTTP 200. Production readonly migration ledger is **60/60**, zero pending, no checksum mismatch or unknown entries; paired encrypted PostgreSQL + private-media backup log marker fresh. **Do not deploy the obsolete Auth064/G11Coupon HW05 image over the newer G11Owner runtime.**

## What remained untested

The original `browser-tests/scan-listener.spec.ts` verified scanner-to-cart quantity, but started by public `/signup` and Mailpit verification. Auth064/G11Owner deliberately blocks signup. Therefore earlier browser QA could verify only the nonfinancial scanner diagnostic, not real authenticated product-to-cart use.

## Scoped test-only fix

- `scan-listener.spec.ts` now reuses the existing **disposable PostgreSQL-only verified Owner** fixture `createDisposableOwnerBrowserSession` instead of public signup; no real user/session/shop or production authentication settings are modified.
- The test verifies that repeated internal Code128 barcode scans resolve the same product and **increase cart quantity 1 → 2**; uses **Tab** suffix for the second scan, tests customer-name focus protection and `F8` scanner focus with **quantity → 3**.
- Selectors for the current BN `বিক্রয় মূল্য (৳) / পিস` label and `পণ্য সেভ হয়েছে` success message are updated. No catalog/UI application code changes. The test never confirms an invoice.
- `scripts/verify-retail-qa.ts` adds a dedicated **strict allowlisted** `OZZYL_RETAIL_BROWSER_QA=scan` mode. The runner sets `OZZYL_QA_APP_ORIGIN` to its own newly allocated localhost Vite port. The existing fixture refuses all non-disposable/non-local/production DBs, unauthenticated or non-Owner user creation and unexpected browser origins. All QA rows and short-lived payout executor are removed when the disposable DB is dropped.
- `tests/issue11-hid-billing-scan-qa-guard.test.mjs` guards the signup-free test, repeat assertions and sandbox-only runner/fixture contract.

## Verified QA

`OZZYL_RETAIL_BROWSER_QA=scan npx tsx scripts/verify-retail-qa.ts`: **PASS**, including:
- Isolated PostgreSQL 18 source migration apply **60/60**, replay **0** new migrations, non-production database.
- Catalog API/RLS native **1/1 PASS** and independent local PostgreSQL snapshot restore **PASS**, 28-table fingerprint, 22-table forced RLS and five NOLOGIN restore roles, no production/ACL/R2 sign-off claimed.
- Chromium actual App Billing / saved product / scan listener end-to-end **1/1 PASS**: internal barcode typed with keyboard-wedge timing + Enter, repeat with Tab, cart quantity 2, customer field protected, F8 scan input and cart quantity 3, **no confirm-sale action**.
- Disposable DB and short-lived test role removed.
- `node --test tests/issue11-hid-billing-scan-qa-guard.test.mjs`: **3/3 PASS**.
- TypeScript `npm run typecheck`: PASS.

The historic `scan-listener.spec.ts` run had first failed on missing loopback origin and stale pre-translation labels; these **test-only issues** were fixed without relaxing the Auth064 public-signup security policy. No actual scanner device, printer paper, customer billing, stock movement or physical barcode reader was attached to this QA run.

## Physical HW05 owner witness still pending

Owner already confirmed separately that **PDF-generated printed barcode physically scans**. This remains scoped positive evidence. For complete HW05 acceptance use a real scanner in the **live Billing Counter** on an authorized, controlled test product: confirm two successful physical scans increment quantity from 1 to 2, Tab/Enter suffix and focus protection, and correct product/stock representation without prematurely confirming a sale. Confirm HW06 reconnect/retry separately. Record device model, print format, masked proof, exact local timestamp and independent witness. Do not submit real customer identifiers to test tools.

**Issue #11 remains OPEN** until the real HW01–HW06, CASH01–04, SUP01–03 and SEC01 acceptance matrix is independently witnessed. This test-only merge does not require a Docker deployment. Do not mark full hardware acceptance or authorize finance release on the basis of browser tests.
