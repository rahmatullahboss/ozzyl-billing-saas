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
