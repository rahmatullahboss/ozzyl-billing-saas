# GL-05R — Tracked, Damaged and Non-restocked Return Document Classification

**Date:** 2026-12-05 (Asia/Dhaka). **Source:** `e774c3cbb5eefa1d4cfae2739763036b0a8c1ec3` on `task/gl05r-return-document-classification-20261205`.

## Scope

Add source-owned **read-only** document classification to the existing Owner Return/Partial Return original COGS review. Reuse `GL05Q` and installed Return/Partial Return tables; no new SQL migration (ledger stays **259**), no financial posting, no new roles, approvals or separate system.

- Count full tracked returns (`invoice_order_returns`) separately from partial return documents (`invoice_order_partial_returns`) and money-out receipts (`refund_records`). A recorded refund alone never proves inventory was restored.
- Count received-but-nonrestocked partial lines from `invoice_order_partial_return_lines`, undelivered cancellations from `unhanded_quantity`, and full return lines without physical restock from `invoice_order_return_lines`.
- Reject mismatching or missing source document counts. Full tracked Return requires original sale cost, location, serial/custody and actual physical restoration linkage before it can become a candidate; current GL-05R **does not** establish that chain and explicitly blocks full tracked returns.
- Refuse a return-cost reversal candidate for received non-restockable/damaged goods or undelivered-only cancellations. These require distinct expense/write-off or cancellation treatment after additional source proof; do not treat absence of stock movement as zero-cost reversal.
- UI displays individual document classes and blockers in the existing Owner Accounting Settings section. The only API remains Owner-only GET with no save or journal mutation.

## Focused acceptance (local pcare)

- Exact GL05R source `e774c3cb` targeted `node --import tsx --test tests/gl05q-return-cogs-source.test.ts` (run from dependency-bearing QA checkout against isolated exact-source tests): **8/8 PASS**. Included original GL05Q coverage plus full tracked, nonrestock, undelivered, document mismatch, duplicate movement/evidence.
- `Dockerfile.pilot` exact-source image build **PASS**, including TypeScript, Vite, esbuild backend. Initial typecheck caught a nullable BigInt reducer; explicitly typed accumulator fixed before final successful build.
- Production PG18 **read-only schema metadata** checks: four required partial return-line columns and one full return-line column present; `ozzyl_app` SELECT on both existing line tables **true/true**. No production data writes or backup/restart caused by development/QA.

## Not established

This is source **classification**, not complete full tracked/serial provenance and not an actual immutable COGS reversal journal. Original Merchant Source/Inventory Asset, refund-money reconciliation, posting receipt digest replay, cross-location, pharmacy-batch, serial custody and source-specific accounting policy remain open. No ordinary app role journal execution or automatic posting may be enabled on the strength of this read-only classification.

## Verified Production release — December 5, 2026

- **Source image:** `ozzyl-billing:gl05r-coverage-e774c3cb-20261205` built from exactly `e774c3cbb5eefa1d4cfae2739763036b0a8c1ec3`; Docker OCI revision label matches. Production `ozzyl-billing-app-1` inspected **healthy** after rollout.
- **Guarded rollout:** `GL05R_COVERAGE_IMAGE_DRY_RUN_PASS` and `GL05R_COVERAGE_IMAGE_RELEASE_PASS` succeeded; repeat dry-run returned `alreadyLive=true` and `productionChanged=false`. Previous GL05Q hardening image kept as rollback.
- **Database and operations:** no migration; **259/259** immutable schema receipts, PostgreSQL container unchanged, **50** prior Compose overlays preserved (51 after release). Paired recovery-readiness preflight PASS; Storefront read-only compatibility and anonymous Owner-only accounting endpoint HTTP **401** PASS. No financial-posting privileges, credentials or journal rows intentionally changed.
- **Reproducibility:** `scripts/gl05r-coverage-image-only-release.mjs`, `ops/releases/gl05r-coverage-e774c3cb.image.yml` and VPS-protected `/data/pos/ozzyl-gl05r-coverage-e774c3cb-release.yml`.
- **Limitations:** no authenticated merchant return-source acceptance or physical barcode/serial test was performed in this release; financial journal posting remains disabled. This is a read-only classification update, **not full COGS reversal coverage**.
