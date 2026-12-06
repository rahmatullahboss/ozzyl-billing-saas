# OPS-07 — G07/G08 Production OFF boundary and activation gap (2026-12-06)

**Review source:** initial `origin/main@43f48e87797791676d3b5ec63837d49f2f065f8c`. Previous local isolated PG18/Chromium QA: [4/4 + 3/3 PASS](POS-OPS07-G07G08-ISOLATED-PG18-CHROMIUM-ACCEPTANCE-20261206-BN.md). **This is a new read-only live availability/security boundary, not live merchant testing or feature deployment.**

## Read-only Production facts

`node scripts/ops07-g07g08-production-readonly.mjs` was executed on the canonical `pcare` host. It checked only the **`ozzyl-billing`** Compose app/PostgreSQL identity, healthy status, fixed loopback API port, PostgreSQL schema metadata and anonymous **GET** requests using invented UUIDs. No session token, database password, merchant UUID/name, production row, payment, stock count, or invoice was read or modified.

| Production observation | Result |
|---|---|
| Running app image / OCI source | `ozzyl-billing:gl05u-refund-parity-1a6a0c76-20261206` / `1a6a0c76cb6026833a6b1a7da3e92786caacd9ec` |
| `app` + `postgres` containers, health and Compose identity | **PASS** — both healthy, project `ozzyl-billing`, API loopback mapping `127.0.0.1:18788` |
| Canonical PostgreSQL `schema_migrations` | **259**; both `068_g07_cycle_count.sql` and `069_g08_product_variants.sql` installed |
| `inventory_cycle_counts` and `catalog_product_variants` | **ENABLE RLS + FORCE RLS both true** |
| Backend `ENABLE_G07_CYCLE_COUNT`, `ENABLE_G08_PRODUCT_VARIANTS` | Both **unset**, therefore no module registration |
| `GET /api/health` | **200** |
| Anonymous `GET /api/shops/<synthetic-UUID>/products` | **401** (auth guard positive control) |
| Anonymous `GET /api/shops/<synthetic-UUID>/stock-counts` | **404** |
| Anonymous `GET /api/shops/<synthetic-UUID>/stock-counts/products/<synthetic-UUID>/snapshot` | **404** |
| Anonymous `GET /api/shops/<synthetic-UUID>/variant-groups` | **404** |

**Current release status:** `G07_G08_PRODUCTION_DISABLED_CONFIRMED`, `activationAuthorized=false`, `readOnly=true`, `productionChanged=false`. These 404s verify *not mounted*, not a claim that all authenticated paths would succeed if enabled. A separate [259/259 full source-ledger checksum proof](POS-OPS07-G07-G08-HISTORICAL-ISSUE-TRIAGE-20261206-BN.md) was already recorded in the earlier OPS-07 audit; the new lightweight probe itself checks installed count, named source migrations and FORCE RLS, **not** every SQL checksum.

## Newly reviewed release/feature-gate limitations

1. **Backend global mount:** `src/app.ts` only registers G07/G08 routes when `ENABLE_G07_CYCLE_COUNT==='true'` and `ENABLE_G08_PRODUCT_VARIANTS==='true'`. Setting these would affect every shop, not just the merchant performing supervised acceptance.
2. **UI build-time gate:** `web/StoreTools.tsx` hides the Stock Count / Size-Color Variant controls behind `VITE_ENABLE_G07_CYCLE_COUNT` and `VITE_ENABLE_G08_PRODUCT_VARIANTS`. Vite replaces these at **image build time**, not runtime. Current `Dockerfile.pilot` runs `npm run build` without a corresponding ARG/ENV for either flag, and canonical `compose.yml` lacks those build ARGs. A backend-only restart does **not** enable the UI.
3. **Existing owner shop capability authority is separate:** `101_commerce_shop_capability_authority.sql` and `shared/commerce-capability-policy.ts` support five named commerce modules, **not G07/G08**. Never inject G07/G08 into old 101 SQL, forge an unknown capability, or treat existing settings as activation evidence. Shop-scoped activation would require a reviewed forward-only extension, API/transaction guards and UI readback, or another proven isolated rollout mechanism.
4. **Old demo/QA proof does not equal merchant proof:** local 259-migration PG18/Fastify 4/4 and Chromium 3/3 are valid narrow engineering acceptance. Neither proves live Owner-activated shop stock-count mutation, branch-local inventory semantics, physical shelf count, barcode printer/scanner, signed Android app, backup cutover or real financial reconciliation.

## Reusable fail-closed operator boundary

**Executable:** `node scripts/ops07-g07g08-production-readonly.mjs`. Policy: `scripts/ops07-g07g08-live-readonly-policy.mjs`; **7/7** isolated pure tests PASS in `tests/ops07-g07g08-live-readonly-policy.test.mjs`. The script is **read-only** and pinned to canonical Docker identity and the reviewed 259-entry schema boundary.

- If the app/DB is unhealthy, container identity or auth-control path is inconsistent, migrations/RLS are missing, or unreviewed global flags are set, it returns **`G07_G08_ACTIVATION_HOLD`** and a nonzero exit. It is not an activation script.
- It rejects exposed G07/G08 API routes when flags say OFF. Even if both backend flags become ON and unauthenticated requests return 401, the preflight **still refuses GO** because compiled web asset attestation and real merchant acceptance are unavailable.
- It does not execute Docker Compose changes, migrations, credentials, HTTP POST, Production backup, GitHub CI, or customer data queries. No release occurred from this task.

## Recommended engineering continuation

Use the existing shared web/API interfaces. Before any Production opt-in: review whether **shop-scoped, Owner-controlled enablement** can reuse the established Commerce capability pattern in a separate forward-only audited change; apply it inside existing G07/G08 authorized write transactions; pair backend deployment flag with a source-pinned **Vite build-time** artifact, and preserve OFF as the default. Then perform targeted exact-source disposable PG18 + browser tests and a supervised real merchant Owner stock/variant workflow. Ensure stock revision, idempotency, RLS, cancellation, refund, and rollback behavior remain unchanged. The future activation requires explicit live state/evidence and cannot be inferred from this report.

**Disposition:** [Issue #28](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/28) remains **OPEN** for Production activation/merchant UAT. Current Master Tracker remains the [single authoritative tracker](POS-MASTER-TRACKER-BN.md); do not open a duplicate tracking file.
