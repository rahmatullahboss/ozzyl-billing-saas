# COM-01 — Existing Subscription Control Center pricing settings (2026-12-07)

## Status: LIVE — SQL279 installed and scoped app released; policy publication pending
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

## Production Release Evidence (7 December 2026)
- Main implementation commit: `6989b2a42e5ad490fc14bf4370c8825c0bbfd2a8`. Exact current-live-base release source: `793f426b619db787ff192ad483708ccefef42cbc`; operator scripts release branch `release/com01-price-catalog-20261207` at `6519fcf4`.
- Current deployed image: `ozzyl-billing:com01-pricing-20261207` **Healthy**. Based on exact prior `com02-percent-v1-20261207` image, keeps COM-02 Dealer and G07/G08 inventory system-wide. Compose diff from 67 existing overlays: only application or migrator image change; no other env/network/service modifications.
- Canonical SQL279 migration with fresh paired DB/media R2 backup check **PASS**: `264→265`; installed checksum verified, application and PostgreSQL containers unchanged during migration, no original migration hash modification.
- Live `/api/health` 200, `/api/ready` 200; anonymous `/api/platform/subscription-plan-settings` 401 and anonymous `/api/platform/dealer-commission-settings` 401. Real owner browser authenticated UAT **not performed**. Storefront read-only parity **PASS** 2 expected/2 visible. PostgreSQL live has **0 published plan policy sets**, Trial stays **15 days**, Dealer 0, Commission Policies 0, existing 8 non-disabled shops unchanged by this release.
- This is the **versioned price Settings UI/API**, not verified card/bKash payment, automatic renewal, plan-assigned merchant entitlement or pricing enforcement. Price activation must be an explicit authorized future publication, and merchant signup/renewal mapping remains separately open.
