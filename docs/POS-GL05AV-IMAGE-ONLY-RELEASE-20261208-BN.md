# GL-05AV — COM02-preserving image-only production release

**Date:** 2026-12-08  
**Source runtime:** `487b2cb50a51168ab012fc48b91322aaf60f5913` (the succeeding Main `4e7f08070f35` adds only the GL05AV QA harness and fixture update).  
**Previous live image:** `ozzyl-billing:com02-public-intake-guard-20261208`.  
**Release candidate:** `ozzyl-billing:gl05av-owner-ap-review-20261208`.  
**Deployment state:** **LIVE VERIFIED — app image-only**, ৮ ডিসেম্বর ২০২৬। Synthetic Owner authorization verified; live merchant Owner UAT remains outstanding.

## Scope and invariants

GL-05AV is a recorded-only, Owner-authorized, shop-scoped AP/payment/return source reconciliation added to the existing Inventory Asset read-only report. This release includes **no new numbered SQL, migration, financial writer, journal posting, change to checkout/stock, merchant data backfill or change to Dealer public application consent**. Retains all existing Owner-only permissions, `REPEATABLE READ READ ONLY`, cutoff and zero-disbursement certification.

The candidate image is built using the current live COM02 image as parent and replaces only `dist/server` and `dist/web` with bundles compiled from the exact Main runtime source. The `dist/sql`, production Node dependencies and all persisted data remain unchanged. Both `VITE_ENABLE_G07_CYCLE_COUNT=true` and `VITE_ENABLE_G08_PRODUCT_VARIANTS=true` were enabled at build time, with image labels verified true.

## Local verification and provenance

- GL05AV source unit 6/6 and minimal supplier PG18 1/1 previously PASS.
- Actual SQL032/033/035/039 Supplier AP migration PG18 1/1 PASS.
- Existing real authenticated Owner chart/inventory Fastify+PG18 regression **1/1 PASS** after fixing the test's obsolete migration 276 assertion and adding the GL05AV purchase columns. Test fix `bb868c5aa5`.
- Separate **full canonical PostgreSQL18 270-migration fresh apply, checksum-backed no-op replay, authenticated Owner Fastify** test PASS. Checks anonymous 401, Cashier 403, foreign shop 403, Owner 200 with `NO_RECORDED_SUPPLIER_AP`, revoked Owner 403 and non-RLS-bypass app role. Portable regression merged to Main in `4e7f08070f35`.
- Focused GL05AV strict TypeScript and Owner TSX checks PASS. Full current Main API esbuild bundle and full Vite Web production bundle with both G07/G08 switches ON **PASS**; full monorepo `tsc --noEmit` exceeded 120-second local check limit and is **NOT** a claimed PASS.
- Candidate Docker image built with `--network=none --pull=false` and parent image pinned. Node compiled server syntax PASS; `GL05AV_READONLY_COMPLETED_DAY_REQUIRED` and read-only mode present; image labels include exact runtime SHA and G07/G08 true.
- Read-only production preflight **PASS**, /data storage **HEALTHY** (182 GiB free at inspection), current app/PG healthy, **73 inherited Compose overlays** found and config-diff verified only `services.app.image` changes. Existing runtime `OZZYL_INVENTORY_ROLLOUT=ALL_SHOPS`, both backend module flags true, COM02 application disabled, no public intake credential, PostgreSQL migration ledger **270**. No live merchant mutation.
- Release script refuses to run without explicit `GL05AV_IMAGE_RELEASE=YES` and its own fresh preflight. Its bounded rollback restores the exact COM02 app image using prior Compose files if the new image or HTTP checks fail; no database rollback or migration is needed.

## Commands and operational custody

Local release workspace retained while active: `/data/pos/pos-gl05av-main-release-qa-20261208`. Release configuration is referenced by absolute Compose path and **must not be deleted** while deployed.

```sh
# Harmless/read-only:
node scripts/gl05av-live-image-preflight.mjs
# Explicit operator-only image release:
GL05AV_IMAGE_RELEASE=YES node scripts/gl05av-live-image-deploy.mjs
```

The release script checks app health, SQL270 count, PostgreSQL container identity, exact unchanged runtime environment, G07/G08, restricted Dealer/Admin anonymous HTTP 401, anonymous GL05AV 401, and public Dealer application still disabled. It makes no live merchant payment, stock, invoice or journal write.

**Boundaries:** synthetic Owner HTTP QA is not actual merchant UAT; no bank disbursement verification, refund receipt accounting certification, supplier AP journal coverage or complete Inventory Asset reconciliation is claimed. Source GL05AU review remains independently pending.

## Actual live deployment receipt — 2026-12-08

- Source/release scripts integrated to Main in `d60276ed9d3b`. Guarded production operator executed `GL05AV_IMAGE_RELEASE=YES node scripts/gl05av-live-image-deploy.mjs`; result **`GL05AV_OWNER_READONLY_IMAGE_RELEASE_PASS`**.
- Running image: `ozzyl-billing:gl05av-owner-ap-review-20261208`; independent Docker inspect confirms **healthy**.
- Runtime-source image label: `487b2cb50a51168ab012fc48b91322aaf60f5913`; build labels for **G07=true, G08=true** confirmed.
- Same 73 pre-existing Compose overlays + a **single app-image-only** overlay. All preceding environment variables unchanged. No PostgreSQL container recreation, schema migration or migration checksum change; independent live readback confirmed **270** migration receipts.
- `GET /api/ready` returned `{"ok":true}`. Anonymous accounting/Dealer/Admin request endpoints denied; COM02 public Partner application remained OFF, Dealer Portal preserved.
- The release script issued no merchant payment, invoice, stock, supplier AP or GL journal write. Normal concurrent merchant activity was not frozen and is **not** claimed to be zero.
- No rollback was required. Prior known-good image `ozzyl-billing:com02-public-intake-guard-20261208` remains the scoped rollback target; retain the release-worktree overlay path while active.
- This is live deployment evidence, not merchant-specific authenticated Owner screen acceptance. GL05AV remains a recorded-evidence-only AP source; `supplierApJournalCovered=false`, `inventoryAssetJournalCovered=false`, `cashOrBankDisbursementVerified=false`, `canPostJournal=false`.
- The full monorepo TypeScript typecheck timed out at 120 seconds in local QA; this is not represented as a PASS. Focused TS and complete API/Web bundling passed.
