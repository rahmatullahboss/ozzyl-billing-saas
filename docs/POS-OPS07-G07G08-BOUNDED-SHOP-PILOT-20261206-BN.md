# OPS-07 / OPS-01 — G07/G08 bounded shop-pilot activation (2026-12-06)

**Scope:** a first, **operator-controlled shop-scoped pilot** using existing G07 Stock Count / G08 Product Variants Fastify routes and React/Capacitor UI. This work **does not add a shop Settings toggle, DB migration, finance writer, new role, global merchant grant or production activation**. Base `origin/main@f18d46e15fd176b84284bfec775b08ea9a906bc2`. Last Production before this change: healthy GL05X image, canonical 259 migration receipts and feature flags OFF.

## 1. What was changed

- Shared pure `shared/inventory-pilot-policy.ts` requires the module's `ENABLE_G07_CYCLE_COUNT` or `ENABLE_G08_PRODUCT_VARIANTS` literal `true` **and** an exact, bounded, comma-separated shop UUID allowlist. `OZZYL_G07_PILOT_SHOPS` and `OZZYL_G08_PILOT_SHOPS` default to **empty**, meaning **NO shop** has access. Every malformed, duplicate, padded, excessively long, unknown or wildcard production list **fails closed**.
- Both existing G07/G08 route families call the shared pilot guard **after session and shop membership authorization**. This is in addition to existing OWNER checks for writes, subscription checks, stock locks, RLS, revision/idempotency/tenant enforcement. A non-allowlisted shop gets 404, not a reachable stock/variant writer. The standalone route data and money logic were not rebuilt.
- An authenticated, no-store `GET /api/shops/:shopId/inventory/pilot-modules` returns `{g07:boolean,g08:boolean}` only after validating the shop/session; Cashier visibility is false for these OWNER-focused action controls. Another shop's Owner cannot query this shop's visibility.
- Shared `web/StoreTools.tsx` uses its existing G07/G08 lazy components. It hides controls until **both** compiled Vite availability **and** the authenticated current-shop API readback are true. On shop change, access is cleared, open variant/count dialogs closed, and stale responses ignored; network failures fail closed without introducing a second frontend.
- `Dockerfile.pilot` accepts **default-OFF Vite build args**. Canonical `compose.yml` and `compose.pilot.yml` bind matching frontend build args and backend runtime flags to a **single per-module** `BILLING_G07_CYCLE_COUNT_ENABLED`/`BILLING_G08_PRODUCT_VARIANTS_ENABLED` (or `PILOT_*`) setting. Each app also receives its distinct exact shop UUID allowlist. A change to a Vite flag **requires a rebuilt, source-pinned app image**; restarting the old image is not enough.

## 2. Security and QA

**All tests on local disposable PostgreSQL18, never the Production database.**

| Verification | Result |
|---|---|
| `tests/inventory-pilot-policy.test.ts` | **6/6 PASS** — flags alone deny; per-module UUID isolation; invalid, duplicate and production wildcard deny; test-only wildcard restricted to `127.0.0.1:55498` disposable database |
| Isolated 18.6 PG canonical migration | **259 apply PASS**; replay **0 new / 259 skipped PASS**; unchanged SQL manifest |
| Existing G07/G08 PG/API + stock race | **4/4 PASS** — RLS, OWNER, variant, checkout/void, receiving/idempotency |
| New `tests/inventory-pilot-shop-access-pg.test.ts` | **1/1 PASS** — permitted Owner, separate active shop Owner 404, foreign shop 403, Cashier 403 on G07, anonymous 401, unauthorized variant create 404/no inserted product, allowed G07 snapshot and G08 group 201, revocation 404 and UI-readback false |
| Chromium isolated PG18 | **4/4 PASS** — existing Stock Count, Variant Manager and pagination; new `inventory-pilot-ui-visibility.spec.ts`: same compiled UI hides controls when server returns `g07:false,g08:false` then shows after positive authenticated readback |
| `npm run typecheck`, `npm run build` | **PASS**; Vite output and bundled Fastify server generated |
| Both Docker Compose YAML definitions, no interpolation | **PASS**; matching server/client flags and default-OFF pilot allowlists |

The integration harness uses test-only `*` allowlists **only** with `NODE_ENV=test`, `OZZYL_INTEGRATION_QA=1`, `AGENT05_DISPOSABLE_PG18=YES`, and both role-specific URLs pointing at the same randomized `ozzyl_r08_qa_<16 hex>` database on disposable local port `55498`. The wildcard is invalid under `NODE_ENV=production`; the QA cluster was not used for Production writes.

## 3. Operational activation contract

**Default:** `BILLING_G07_CYCLE_COUNT_ENABLED=false`, `BILLING_G08_PRODUCT_VARIANTS_ENABLED=false`, `BILLING_G07_PILOT_SHOPS=` and `BILLING_G08_PILOT_SHOPS=`. The former toggles must be passed consistently to the API process **and at web-image build time**. A string `true` does not enable a shop if its UUID is absent from the corresponding list. Both features may be activated independently for specifically authorized pilot shops; all other shops remain closed even when a backend route is mounted globally. No wildcard is permitted for Production.

**Existing workflow still required:** Confirm source-pinned rebuilt web artifact, live schema/RLS and PostgreSQL authorizations, explicit pilot shop UUIDs from the existing shop identity (do not guess), guarded release, authenticated Owner positive and non-pilot/foreign/Cashier negative requests, stock/variant UI smoke, and rollback using the prior healthy image/config. Do not edit existing numbered SQL or use Owner/migration credentials as application writers. Do not claim physical scanner/printer or signed Android acceptance from Chromium.

**Remaining for Settings-driven full activation:** an audited, restricted authority allowing an Owner to self-opt-in or an authorized admin to configure shop settings, not global environment edits. The existing `commerce_shop_capabilities` from immutable migration 101 covers different modules; do **not** repurpose its enum or historical SQL without a separate reviewed forward migration/adapter. Until then, this task is a **bounded operator-controlled rollout**, not completed self-service Settings.

## 4. Follow-up release result (later on 2026-12-06)

The shop-pilot code itself was subsequently merged as exact Main `b0d1efcee7d5f305968d0e9355f8c8e7eacfc039` and deployed via a guarded **app-image-only**, source-pinned rollout. [Actual Production release evidence](POS-OPS07-G07G08-PILOT-LIVE-DEFAULT-OFF-20261206-BN.md): healthy app, unchanged PostgreSQL container/259 canonical migrations, restored storefront parity, new availability route anonymous **401**, G07/G08 routes **404**. Both feature flags remained OFF; no shop activation was performed. The earlier lines in this document describe initial engineering scope before this separate image release.

## 5. Tracker and issue boundary

[Master Tracker](POS-MASTER-TRACKER-BN.md) stays authoritative. [Issue #28](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/28) remains **OPEN** pending actual scoped Production activation, Owner merchant acceptance, physical/native verification and eventual Settings controls. Prior read-only [Production OFF audit](POS-OPS07-G07G08-LIVE-OFF-BOUNDARY-20261206-BN.md) remains valid for the pre-activation image.

Development/tests did not touch live merchant data, stock counts, money, database roles, migrations, external services, or backups. Only merged/deployed source that has been independently verified on current Main should be labeled LIVE.
