# COM-01 Platform Admin — Unpaid Plan Request Review (8 December 2026)

## Scope
Reuses existing Platform Subscription Dashboard, authenticated Platform Admin session and COM-01 immutable merchant plan-choice source. **Read-only review only.** No payment verification, automatic subscription renewal, access change, invoicing, refunds, Dealer accrual, payout or new bank/e-wallet writer.

- SQL283 adds `platform_admin_subscription_plan_requests` as restricted `SECURITY DEFINER` function, authenticated with `platform_subscription_plan_admin_locked` against the actual HttpOnly-cookie session, active verified Admin. The generic POS app has no raw SELECT access to plan requests and no EXECUTE on this function. Query returns only shop UUID/display name, chosen plan version, plan/months, canonical exact minor-unit amount and submitted timestamp; no shop customer/merchant POS records, no requester email, private contact/PII or payment secrets.
- Stable descending `created_at,id` keyset pagination, bounded 1–50 and 21-row fetch when page size=20. Before timestamp and UUID must be supplied together. Unconfigured shop plans leave this queue empty, never fabricate a payment.
- New `GET /api/platform/subscription-plan-requests` verifies Platform Admin both in ordinary identity gate and the independent Auth Control restricted SQL credential. Returns `items,hasNext,nextCursor` and explicit `paymentVerified:false`, `subscriptionChanged:false`, `commissionAccrued:false`.
- Existing Platform Subscription Dashboard includes responsive read-only request cards, Refresh, Load More; no Paid, Approve, Execute Payout or Entitlement action.

## Validated locally
- Real isolated PostgreSQL 18 **269/269 migrations fresh + replay PASS**.
- Authenticated Fastify API: anonymous 401, Cashier/non-Admin 403, Admin cross-shop minimal request read, exact keyset pagination, malformed cursor 422, revoked Admin 403. PASS.
- Chromium 360px **2/2 PASS**: cross-shop page, exact taka and Unpaid display, no payment buttons; revoked Admin fail-closed.
- TypeScript and system-wide G07/G08-preserving Web/Fastify build PASS.

## Open dependencies
Admin review alone is **not** verified PSP settlement or manual payment attestation, does not implement payout or refund reconciliation. Approved provider, payment source evidence, actual contract and independent Finance verification still needed to activate those financial writers. The Owner-facing Subscription Plan Selection release SQL282 must be installed before SQL283.
