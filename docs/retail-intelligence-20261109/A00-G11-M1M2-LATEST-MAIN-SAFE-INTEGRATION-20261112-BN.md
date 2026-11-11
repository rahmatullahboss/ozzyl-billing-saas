# A00 G11 M1/M2 source integration — 12 November 2026

This checkpoint reconciles Agent 09's standalone, additive draft-only files with main's production-deployed AUTH064 identity/Consent boundary. It does not activate marketing, money, messaging or new UI navigation.

## Source and file ownership

- Base: `main@9bcd91a3feddd59fd1cf44121a935e3594e2edca`.
- Upstream Agent 09: `task/g11-agent09-m1-coupon-transaction-20261111@2225576e71b97176b5ca9c8b225ca004126f67b1`.
- A00 integration branch: `integration/g11-m1m2-reuse-current-main-20261112`.
- Exactly **23 added files** from Agent 09; existing authentication, customer, checkout, refund, stock, ledger, migration manifest, SQL, API routing and app entrypoint remain unchanged.
- One compatibility fix in the copied `tests/g11-campaign-preview-pg.test.ts`: migrate the source assertion from historical `051 / 055` to current forward-only **060 / 064** and allow an explicitly flagged fresh loopback disposable PG18 test DB. Never use production, the shared default QA database or another agent's database. No source business behavior was changed.

## Verified integration gates (main-derived combined commit)

- Exact code SHA before this documentation: `451c9f24e06a826884ed4dba1d633bbe3f53817b`.
- `npm run typecheck`: PASS.
- Focused G11 Native tests: **67/67 PASS**, including **4,004** deterministic exact-poisha discount quote scenarios.
- Full `npm test` inside existing disposable PG18 runner, including real two-shop G11 read-only projection: **601 tests; 565 PASS, 0 FAIL, 36 SKIP**. Forward-only **60/60 migration apply/replay PASS**, AUTH064 consent adversarial checks intact, temporary Docker removed.
- `npm run build`: PASS.
- `npm run test:ops`: **18/18 PASS**.
- `npx playwright test --config browser-tests/g11-campaign-draft.config.ts`: **5/5 Chromium PASS** (320/390 px, OWNER/CASHIER visibility, stale preview cancellation, no messages, Bangla/English).
- No production data mutation, migration, provider call, send or runtime restart.

## What now exists in source only

- `shared/g11-coupon-quote.ts`: exact-integer quote for a hypothetical coupon. **No coupon issued, claimed, redeemed or posted**.
- `src/g11-coupon-checkout-contract.ts`: typed transaction/compensation port, not connected to existing invoice/return code or a PostgreSQL ledger.
- `shared/g11-campaign-draft.ts`, `web/G11CampaignDraftPanel.tsx`: ephemeral **Owner-only draft UI candidate**, not mounted in navigation; cannot send/export messages or submit provider approval.
- `src/g11-campaign-preview-service.ts`: reuses RI-03 read-only segment SQL; never reads contact details and always returns **eligible=0**, suppressed=selected, sender disabled, kill switch engaged. This is **not verified recipient eligibility**.
- `src/g11-campaign-preview-routes.ts`: strict OWNER+CSRF candidate route, **not registered** in `app.ts`.
- Existing production Customer Management already mounts the SMS/EMAIL `MarketingConsentPanel` in Owner Customer Detail; that existing behavior is not reimplemented or modified.

## Remaining independent release gates

1. Review and mount the owner-only M2 draft and read-only zero-eligibility endpoint, if product UX requires them, using one existing React/Vite and Fastify app. No customer-contact export.
2. M0: direct customer self-service verification, independent unsubscribe/STOP and WhatsApp scope are **not** implemented. Owner-recorded affirmative Consent cannot be interpreted as verified customer/provider permission to send.
3. M1: atomic Coupon PostgreSQL tables, scoped RLS, actual existing checkout/return adapters, duplicate redemption/void/refund proof, read-back and real PG18 evidence must come before redemption release.
4. M3–M5: no provider credentials, template approval, actual WhatsApp/SMS delivery, campaign outbox, loyalty, paid marketing, financial claims or launch.
5. Hardware Issue #11 and actual human GIS Google sign-in UAT remain separate.

**User-facing commitment:** Ordinary Billing, stock, refund and auth must never be blocked by draft/coupon code. Production remains on existing healthy AUTH064 runtime until an independently qualified release is authorized.
