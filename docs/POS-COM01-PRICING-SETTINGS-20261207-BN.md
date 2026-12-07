# COM-01 — Existing Subscription Control Center pricing settings (2026-12-07)

## Status: VERIFIED_LOCAL; NOT YET DEPLOYED
Source branch `feat/com01-subscription-pricing-settings-20261207`; base Main `af54d4864eb78afcd22aef6108d1e14ebd81471d`.

Reuses `src/app.ts`, `src/auth-control-db.ts`, `web/PlatformSubscriptionDashboard.tsx`, existing login/RBAC, Subscription Control Center, and global Trial Settings. **No new subscription engine, duplicate financial ledger, merchant POS money read, auto charge, or retroactive shop-access writer.**

## Delivered
- Forward-only **SQL279** immutable full-version `platform_subscription_plan_sets` for prospective BDT plan pricing. All prices use decimal-string paisa, billing periods 1–36 months, separate plan names/keys, enable/disable for prospective pricing, and 30-plan max; published versions immutable with effective date.
- SQL functions `platform_read_subscription_plan_set` and `platform_publish_subscription_plan_set`, current authenticated Platform Admin session verified within PostgreSQL with row locks, no anonymous access, full version compare-and-set, exact idempotent Request ID, bounded validation. `ozzyl_auth_control_writer` can EXECUTE, has **no direct plan table DML**; ordinary `ozzyl_app` cannot call publisher.
- Authenticated Admin API `GET/POST /api/platform/subscription-plan-settings`, independent of merchant checkout. Errors 403/409/422; no-store. Returns explicitly `paymentVerified:false`, `renewalApplied:false`, `entitlementsChanged:false`.
- Existing Platform Subscription Dashboard includes responsive plan price Settings: edit/add plans, multiple billing periods, BDT exact 2 decimals, planned effective time, reason, same-request retry, version readback. Published plan set is *not* automatically a public marketing claim, payment, price charged, subscription renewal, authorization/entitlement grant or trial override.
- Does not seed unapproved prices. Proposed Starter ৳199, Business ৳399, Professional ৳699, Enterprise ৳1499 are displayed **only as examples** pending Owner verification, not hard-coded authoritative defaults.

## Acceptance run locally, isolated pcare only
- `npm ci --offline --ignore-scripts --no-audit --no-fund` PASS.
- `npm run typecheck` PASS.
- G07/G08 system-wide-enabled Vite/API `npm run build` PASS.
- `env -u CI NODE_ENV=test node --import tsx scripts/com01-subscription-plans-pg18-qa.mjs`: **265 canonical PG18 migrations fresh and replay PASS**, strict version/idempotency and duplicate/invalid plan security, true immutable UPDATE/DELETE denial, restricted writer role/normal app deny, live Fastify-like HTTP unauthorized 401/403, valid Admin read/publish/retry/stale 409/invalid 422/revoked 403 PASS. The disposable PG container was deleted.
- `env -u CI NODE_ENV=test npx playwright test --config browser-tests/com01-plan-pricing.config.ts`: **2/2 Chromium 360px PASS** including exact retry, price field arithmetic, no horizontal overflow and unavailable fail-closed.
- No production payment/refund/settlement data, merchant active_until, trial durations or subscriptions changed.

## Remaining full Commercial Growth plan (separate, open)
- Production SQL279 admission, scoped image overlay, real authenticated Super Admin UI acceptance, and settings publication.
- Subscription plan catalog to merchant signup/renewal price matching and immutable receipts/entitlement source; no plan auto-debit until verified provider integration.
- COM-02 actual certified receipt-to-earning flow and audited manual payout/refunds; signed contract/portal activation.
- PAY-01 QR / bank/PSP provider integration, OFF-01 offline sale commit path, TAX-01 and optional merchant-specific features.

This file is a scoped release evidence doc, not an alternate Master Tracker.
