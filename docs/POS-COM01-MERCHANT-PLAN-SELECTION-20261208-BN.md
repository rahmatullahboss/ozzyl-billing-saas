# COM-01 Merchant Plan Choice — 8 December 2026

## Scope and invariant
Existing `web/AccountSettings.tsx`, Subscription Notice, signed-in Shop Owner membership, published price catalog and restricted `authControlClient` reused. Introduced an **immutable unpaid plan-choice request** that does not activate any merchant subscription, charge a card/bKash/Nagad account, create an invoice, post a Dealer commission, change a trial, extend `shops.active_until` or assert PSP verification.

- SQL282: `platform_subscription_plan_requests` immutable append-only, 20-row bounded Owner read. Row stores canonical full policy version, plan slug, period, exact minor-unit price and request idempotency key. Only current effective Owner-published enabled policy is eligible. No client-supplied amount, direct table grants, or access by the ordinary `ozzyl_app` role. Dedicated Auth Control writer can EXECUTE only fully validated SECURITY DEFINER functions. Live session, verified email, Owner role, active membership, shop and request key locked and verified. Cross-shop, cashier, token revocation and disabled plan reject.
- REST: `GET/POST /api/shops/:shopId/subscription-plan-requests` only after canonical `requireShop(...,true)`, with separate database role/signed cookie revalidation. POST rate-limited to 12/hour, exact idempotent replay, HTTP 403/409/422 on role/version/invalid request. Money always from SQL price-version snapshot.
- UI in existing Shop Settings → Subscription: plan/period selection; exact BDT amount, no payment button, same-request retry and read-only last 20 unpaid requests. Old plans/requests remain immutable after later price publication, no grandfathered shop changed.

## QA — source candidate
- Actual isolated PostgreSQL 18 fresh canonical **268 migration** apply/replay PASS.
- Security tests: exact request idempotency, mismatch requestKey, stale price version, disabled/unavailable period, cashier and other-shop role deny, wrong session token, immutable UPDATE/DELETE refusal; no shop active_until, canonical SaaS receipt/entitlement or Dealer commission mutations. PASS.
- Real Fastify authenticated GET/POST 401/403, exact replay 201 with identical request id, invalid amount injection 422, stale request 409, revoked session 401. PASS.
- Chromium 360px **3/3 PASS**: 12-month BDT, lost-response same-key retry, UNCONFIGURED empty state, untrusted history fail-closed.
- `npm run typecheck` PASS.

## Production notes
Owner has not yet published a current Plan Version. Therefore this UI safely shows an unconfigured state, accepting **zero** requests until an authorized plan is published. Price selection remains a request for manual follow-up only. No real payment provider or verified settlement supplied, so automatic charge, activation, entitlement or Dealer payout remains **open**. Do not mislabel this as paid, renewal, or fully completed COM-01.
