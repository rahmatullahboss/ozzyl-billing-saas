# A00 — G11 Coupon Owner/Cashier UI and Invoice Proof Gate (12 Nov 2026)

**Status:** SOURCE-ONLY, pending independent Coupon 065 production activation. All G11 Coupon flags default OFF. The ordinary Billing, Credit/Delivery, Stock, Cash Refund, Auth, Consent and non-coupon receipt remain unchanged.

## Canonical integration

- Existing Fastify app now registers `src/g11-coupon-routes.ts`: authenticated and separately CSRF-checked shop-scoped Coupon status, Owner-only GET list, POST draft, one-time Owner activate, permanent close, and OWNER/CASHIER quote. Actions depend on `G11_COUPON_LEDGER_PRESENT=true` and `G11_COUPON_MANAGEMENT_ENABLED=true`; quote depends on independent `G11_COUPON_POSTING_ENABLED=true`. Missing credentials fail closed.
- Every Owner mutation uses the **existing `scopedG11CouponCheckoutTx`** and tested Owner membership/subscription, plus an audit_event in that same PostgreSQL transaction. Cashier cannot create/activate/close or see full Owner offer list.
- Quotations use the server's `calculateLines`, an existing, active, shop-owned customer, and the original locked coupon/usage repository. The client cannot submit its own discount/usage count. Quote response is expressly provisional, never a financial commit.
- Candidate `sql/065_g11_coupon_financial_ledger.sql` now adds a **trusted `code_snapshot`** on the immutable redemption, filled by the trigger from the locked offer. A normal invoice read can select its **own used coupon code** without any generic database permission on secret unused Coupon Offers.
- `src/app.ts` existing `loadBill`: when the 065 ledger-present flag is ON, read the single shop-scoped immutable coupon receipt and its summed reversal in the same authorized invoice snapshot. Return `coupon: {code, appliedMinor, creditedMinor, remainingMinor, recordedAt}`. When 065 is OFF, return `coupon:null` without querying nonexistent tables.
- Existing `InvoiceTemplates.tsx`: thermal/POS and paper/A4/A5 templates display coupon code, applied discount and reversed discount separately. No duplicate refund or provider settlement is inferred.
- Existing `CustomerManagement`: a collapsible Owner Coupon Manager appears **only when the server independently confirms management is enabled**. Owner can create inactive drafts and explicitly activate/close, with forms for exact-poisha fixed or basis-point percent discount, minimum spend, maximum discount, time limits, global and per-customer usage limits.
- Existing `BillingWorkspace` has a compact Cashier/Owner coupon field only if the server confirms posting enabled. A selected registered customer is required; tax-ON, manual discount stacking and tracked order coupon use remain prohibited. A stale quote (cart/customer/shop changes) is invalidated by a signature. Checkout calculates exact payable from the independently verified quote, and the existing Fastify coupon-enabled `POST /bills` **rechecks it under the same PG transaction**.

## Isolated financial and UI evidence

- The feature QA source SHA before this document is `30970b3a0a689d1aaaecb235e9d217dd41b4c7c0`, merged from the candidate with HW05 operator changes on `main@8111458`.
- Fresh localhost-only PostgreSQL 18: canonical **60/60 migrations apply/replay**, followed by candidate 065 applied **only in disposable QA**; encrypted-compatible synthetic dump/independent restore; 3 FORCE RLS coupon tables; no production data touched, temp container removed.
- Actual authenticated Fastify Owner draft/list/activate/close and Cashier quote, refusal of Cashier Owner mutation and cross-shop access PASS; coupon receipt readback before/after refund shows 1,000 applied/1,000 reversed; historical coupon invoice remains readable when posting and management are switched OFF; all mutation flags fail closed.
- Actual canonical coupon full-paid bill, same-key replay, idempotency-conflict rejection, full refund/Owner void, tracked return 333+667 exact coupon credits, SQL deferred unbacked refund/partial closure denial and ordinary Billing/Refund/Tracked Return regressions PASS.
- Full `npm test` **602 total, 566 PASS, 0 FAIL, 36 SKIP**; TypeScript and production Web/API build PASS; dedicated **5/5 Chromium coupon UI** with 320/390 px, dark-friendly layout, Owner state changes, Cashier-only quote, stale cart and thermal/A4 receipt readback; existing campaign draft UI **5/5 Chromium PASS**; operations **18/18 PASS**.
- An isolated SQL patching error was discovered by the database test and corrected by reconstructing candidate 065 from `main` and applying a strictly three-line patch. The final single-copy SQL differs by three added lines, not an accidental duplication.

## Still NO live coupon release

1. Production migration manifest still contains **60** migrations; candidate 065 **NOT REGISTERED**. No `g11_coupon_*` production tables.
2. `G11_COUPON_CHECKOUT_DATABASE_URL` production writer not provisioned. `G11_COUPON_LEDGER_PRESENT`, `G11_COUPON_MANAGEMENT_ENABLED`, `G11_COUPON_POSTING_ENABLED` must remain OFF until formally released. No Owner/Cashier coupon activation in production merely because the source has been merged.
3. Tax-ON, product-scoped coupon rules, tracked-order coupon at initial checkout, refund provider reconciliation, merchant physical UAT, full financial browser with real production-like RLS and multi-admin concurrent action are independent blockers.
4. Any eventual migration/release must have the CURRENT production encrypted paired R2 DB+private-media backup, independent PG18+media restore evidence, dedicated least-privilege writer, no downtime and exact smoke/rollback procedures. Do not bypass payment/stock/idempotency gates.
5. Marketing campaign sending and customer contact exports stay OFF. G11 Issue #12 remains OPEN.

**Safe merge:** additive schema-candidate/UI/API/receipt source only, no deployment of coupon flags or 065 migration. All other agents' HW05 scanner and finance changes are preserved.
