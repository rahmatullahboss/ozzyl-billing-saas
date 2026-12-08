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

## Verified Production Release — 8 December 2026
- Main feature SHA: `e24c977af53cf35273ee0a50cdb40e6b68a31b97`. Scoped release script and Docker source branch `release/com01-admin-plan-queue-20261208` at `95a7d6b4`.
- Current Production app `ozzyl-billing:com01-admin-plan-20261208` **Healthy**. Inherits exact previous `ozzyl-billing:com01-merchant-plan-20261208`; previous **71 Compose overlays** preserved, only migrate/app image changes, no env/DB container changes. G07/G08 ALL_SHOPS, Dealer Portal and public owner pricing remain.
- Forward-only canonical SQL283 with fresh paired database/private-media recovery freshness check **PASS**; installed migration receipts **268→269**, immutable SQL checksum matched. Generic `ozzyl_app` function EXECUTE denied, independently restricted `ozzyl_auth_control_writer` EXECUTE permitted.
- Isolated PG18 269 apply/replay, real Fastify anonymous401/Admin403/authorized bounded paginated read and revoke403 PASS, 360px Chromium **2/2 PASS**, TypeScript and exact G07/G08-enabled Web/API build PASS.
- Live anonymous Admin queue HTTP401, shop Owner Plan Requests HTTP401, public pricing still `UNCONFIGURED`, Storefront **2/2 product parity PASS**, app Healthy. Production remains at **0 published pricing policy, 0 plan requests, 0 Dealer accounts, 0 owner-certified SaaS receipt and 0 entitlement activations**. Read-only queue currently empty, **no payment or payout**.
