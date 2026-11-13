# Ozzyl Billing Online Storefront — Implementation & QA Handoff (13 Nov 2026)

## Status

**Implemented on isolated GitHub branch `feat/storefront-shared-catalog-20261113`. NOT merged or deployed.**
Source: `rahmatullahboss/ozzyl-billing-saas`. One Fastify API, one PostgreSQL, one React/Vite frontend and existing Capacitor Android shell remain authoritative. No duplicate POS catalog, invoices, payments, stock or customer engine.

Scalius storefront was used only as a visual/UX reference. **No AGPL source code, private media, credentials or Scalius database schema were transplanted.** Confirm license obligations before any literal Scalius source reuse.

## Implemented

- Public per-shop storefront at `/store/:slug`: responsive hero, **server-side global category filtering**, search, paginated active-published PCS catalog, image, price, stock availability and cart.
- COD buyer **request**, not instantly accepted sale, submitted with a browser idempotency key and server-authoritative price/quantity/stock validation. Repeat submissions replay the same reference. Anonymous requests rate limited.
- Merchant-only `/app/online-store`: public Storefront on/off, tagline, **searchable paginated product publishing**, order request list, accept or reject. Accept requires a merchant-selected expected delivery date (not an invented next-day promise).
- On accept, the existing `createOrder` tracked-order service creates the invoice and reserves stock in a single tenant-scoped transaction; no parallel accounting writer. Pending requests do not reserve stock; zero initial payments means unpaid/COD. Rejections create no invoice.
- Concurrent acceptances on overlapping catalog rows lock before canonical financial/stock work; scoped customer advisory lock prevents duplicate customer upsert deadlocks. Second request fails when last stock already reserved.
- Published product media is read via existing `configuredMediaStore` and checked against its content digest. Scoped image responses use a 60-second public cache with ETag; publication/subscription is rechecked on revalidation. No direct public media directory or backup-R2 exposure.
- New forward migration `066_storefront_requests.sql`: merchant settings and publication flags default to **OFF**, request table with forced tenant RLS and narrow privileges.
- Owner-only navigation in both desktop and mobile. Public page does not require merchant account authentication.

## Local QA evidence

Local isolated QA worktree: `/data/pos/ozzyl-storefront-qa-20261113`.
Local disposable PostgreSQL 18 DB: a **randomly named** `ozzyl_billing_storefront_*` database on loopback-only QA port 55492. `scripts/verify-storefront-disposable-qa.ts` creates it, runs migrations/tests using synthetic data, then drops it. No shared or production database is modified.

- `npm run typecheck`: PASS.
- `npm run build`: PASS (Web Vite + bundled Fastify; known existing Vite chunk warnings only).
- `npm run test:unit`: PASS 4/4.
- `node --import tsx --test tests/app-location.test.ts tests/cp80-forward-only-migrations.test.ts tests/storefront-policy.test.ts`: PASS 13/13.
- `npx playwright test --config browser-tests/storefront.mock.config.ts`: PASS 2/2, browser UI with mocked public API, desktop checkout and mobile grid.
- `node --import tsx scripts/verify-storefront-disposable-qa.ts`: PASS; **61** fresh SHA-256 migration-ledger entries on a new disposable PostgreSQL database, then automatic database cleanup.
- Disposable runner's **5/5** tests PASS (4 policy + 1 end-to-end HTTP/PG). Includes public category filtering, unpublished product omission, tenant isolation, request replay/mismatch, missing delivery date refusal, pending no-reservation, owner-selected delivery date, canonical invoice creation, stock counts and simultaneous last-unit acceptance. The concurrency test initially exposed PostgreSQL deadlock and was fixed before final PASS.
- `node scripts/verify-storefront-browser.mjs`: PASS on installed Chrome; mobile storefront product → cart → COD buyer request and horizontal-width checks.
- A broader old regression command (`order-delivery-api.test.ts` with other cases on a non-disposable default database) was NOT accepted as a release gate: its Order API case stopped at a pre-existing **029 migration namespace conflict** (`029_pharmacy_mode` vs `029_catalog_measured_units`); no SQL was applied by that failed migration. Other 7 tests in the combined command passed. Independent baseline reconciliation is required; do not mark the full suite PASS.

These results do **not** certify production readiness or successful gateway/courier delivery.

## Release HOLD and next gates

1. **Migration namespace**: 066 is a candidate. A00 must reconcile 065 G11 migration and all recent main branch/locally unpublished changes before any merge. Do not silently renumber or rewrite historic checksums.
2. **Production readiness**: exact combined SHA full regression, Android compatibility, scoped PostgreSQL tenant/RLS/role checks, concurrent order acceptance, media and DB paired backup/independent restore, migration rollback/recovery, and live smoke.
3. **Release coordination**: production migrator, storefront activation, `main` push and deploy require the applicable standing owner authorization, qualified exact-SHA release evidence and independent backup/restore gate; do not bypass an unresolved blocker.
4. **First-version limitations**: only PCS catalog and COD request/owner acceptance. No verified online PSP, automatic courier booking, custom domain support, product variations, instant buyer order acceptance, or advanced product detail/CMS pages. These can be added using the existing canonical services.
5. Merchant shop stays private until the owner enables it and publishes each eligible product.

## Key source files

`src/storefront-routes.ts`, `shared/storefront-policy.ts`, `web/PublicStorefront.tsx`,
`web/OnlineStoreSettings.tsx`, `web/storefront-public.css`, `web/online-store-settings.css`,
`sql/066_storefront_requests.sql`, `tests/storefront.integration.test.ts`,
`tests/storefront-policy.test.ts`, `browser-tests/public-storefront.mock.spec.ts`,
`browser-tests/storefront.mock.config.ts`.

All other existing POS/Android/accounting systems remain in place.
