# OPS-07 — G07/G08 bounded shop-pilot code deployed, both features default OFF (2026-12-06)

**Deployment verified LIVE** for source `b0d1efcee7d5f305968d0e9355f8c8e7eacfc039`. This is a **code availability** rollout, **not** an activation of Stock Count or Product Variants for any shop. Source implementation and QA: [bounded pilot](POS-OPS07-G07G08-BOUNDED-SHOP-PILOT-20261206-BN.md).

## Guarded image-only release

| Property | Observed result |
|---|---|
| Previous app image | `ozzyl-billing:gl05x-refund-channels-0740fce8-20261206` |
| New app image | `ozzyl-billing:ops07-g07g08-pilot-b0d1efce-20261206` |
| Docker image OCI source revision | Exact `b0d1efcee7d5f305968d0e9355f8c8e7eacfc039` |
| Operator execution | `OZZYL_OPS07_G07G08_PILOT_DEPLOY=YES node --import tsx scripts/ops07-g07g08-pilot-image-only-release.mjs --deploy` |
| Pre-deployment dry run | `OPS07_G07G08_PILOT_IMAGE_DRY_RUN_PASS`; 57 canonical Compose overlays, source/schema identity, backup freshness, active app/database healthy |
| Release result | `OPS07_G07G08_PILOT_IMAGE_RELEASE_PASS` |
| App/database state | New app healthy; original PostgreSQL container was **not restarted** |
| Compose diff | **App image ONLY**; original environment, ports, networks, other containers, auth writer credentials, Docker flags unchanged |
| Canonical migration ledger | **259/259** installed; source SHA256 match, unknown/mismatched/pending all empty, no migration applied |
| Backup/rollback | Fresh existing backup evidence checked read-only; previous GL05X image retained for rollback |
| Read-only public storefront acceptance | **PASS**, existing published/eligible product parity maintained |
| New authenticated availability API | Anonymous synthetic UUID `/api/shops/:shopId/inventory/pilot-modules` returns **401** |
| G07/G08 actual Production routes | `/stock-counts` and `/variant-groups` remain **404**, confirmed before and after image deployment |
| Backend flags | Both `ENABLE_G07_CYCLE_COUNT` / `ENABLE_G08_PRODUCT_VARIANTS` unset, logically **OFF** |
| Existing PG18 RLS | Both `inventory_cycle_counts` / `catalog_product_variants` **ENABLE RLS + FORCE RLS** |
| Follow-up live preflight | `node scripts/ops07-g07g08-production-readonly.mjs` = `G07_G08_PRODUCTION_DISABLED_CONFIRMED` on deployed image |
| Idempotent release dry-run after deploy | PASS, `alreadyLive:true`, 58 Compose overlays, `productionChanged:false` |

Both the new release override [`ops/releases/ops07-g07g08-pilot-b0d1efce.image.yml`](../ops/releases/ops07-g07g08-pilot-b0d1efce.image.yml) and replayable [guarded release script](../scripts/ops07-g07g08-pilot-image-only-release.mjs) were source-recorded after the image build. The external canonical override path on the host is `/data/pos/ozzyl-ops07-g07g08-pilot-b0d1efce-release.yml`; the script verifies exact equality, Compose identity, image label, backup/readiness/ledger, safe single-service config diff, and performs rollback on an unhealthy candidate. It does not apply SQL or manipulate stock or accounting records.

## Remaining activation/merchant tasks

- Both G07 and G08 remain unavailable in merchant UI, by design. A default-OFF image deployment is **not** a claim of real merchant acceptance.
- To run a bounded pilot later, the deployment must explicitly use the same per-module `BILLING_G07_CYCLE_COUNT_ENABLED=true` / `BILLING_G08_PRODUCT_VARIANTS_ENABLED=true` for **Vite build-time and backend runtime**, and a finite allowlist of verified, chosen shop UUIDs via `BILLING_G07_PILOT_SHOPS` / `BILLING_G08_PILOT_SHOPS`; all other shops must remain denied.
- Owner self-service Settings is **not yet implemented**; it requires a separately audited authorization change. Do not rewrite immutable commerce capability SQL 101, grant ordinary `ozzyl_app` activation writer access, invent a shop ID, enable a Production wildcard, or enable features for all merchants.
- Actual authenticated Owner positive/foreign-Shop/Cashier negatives on Production and physical scanner/printer/Android acceptance remain next; isolated 5/5 PG18 + 4/4 Chromium QA is valid engineering evidence but not a substitute.
- No further database or rollback/backup operations are implied by this documentation-only evidence commit.

**Status:** [OPS-07/OPS-01 Master Tracker](POS-MASTER-TRACKER-BN.md) stays PARTIAL for actual feature activation. [GitHub Issue #28](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/28) remains OPEN until Owner-selected pilot and real usage acceptance.
