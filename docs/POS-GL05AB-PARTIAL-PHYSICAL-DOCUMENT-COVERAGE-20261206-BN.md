# GL-05AB — Partial Return complete physical document-line coverage

**Date:** 2026-12-06 (Asia/Dhaka). **Status:** LIVE_VERIFIED / READ_ONLY_PHYSICAL_SOURCE. **QA + Docker source SHA:** `b2ffdf53165b80224cc453153f895133955b7d4f`. **Production image:** `ozzyl-billing:gl05ab-partial-source-b2ffdf53-20261206`.

## Defect closed

The earlier Return COGS review could consider an invoice's partial Return source candidate on the strength of **one verified physical RETURN** even when a second restocked line from the **same partial document** was missing. The original-sale readback also did not have a conservative direct original SALE fallback for a partial-return document; it covered `reverses_id`, full-return and pharmacy-original links.

GL05AB extends the existing read-only Return COGS source workflow, not the financial posting workflow.

## Implementation

- New `src/retail/gl-return-partial-physical-coverage.ts` builds an invoice/shop correlated aggregate using the immutable `invoice_order_partial_returns`, `invoice_order_partial_return_lines`, `stock_movements` and `invoice_lines`. It independently counts document lines and physically restocked lines; requires exactly one physical RETURN movement with matching document ID, invoice line, product and quantity; sums expected vs observed pieces; checks missing/mismatched lines, orphan movement IDs, documents without any restock and ambiguous original SALE line count. It does not infer physical restoration from a refund-money record, credit note or undelivered reservation.
- Existing `gl-return-document-link.ts` gets a conservative `partialReturnOriginalSaleJoinSql` that matches **one and only one** original SALE stock movement for the exact shop, invoice line, product, source/return location and documented restock quantity. Multiple SALE movements (uncertified split/delivery/serial/batch) deliberately **fail closed**.
- `gl-return-cogs-source.ts` includes `partialPhysicalCoverage` and `partialPhysicalCoverageMatched` in existing Owner reader. Missing, invalid, overbound or discrepant physical coverage adds `PARTIAL_RETURN_DOCUMENT_LINE_COVERAGE_MISMATCH`; also reconciles the total number of physical partial events independently of document IDs. When blocked, **sourceCostMinor=null**, `costAllocations=[]` and `canPostJournal=false`.
- Existing `web/retail/GLReturnCogsSourceReview.tsx` displays verified/expected line and piece counts, orphans, ambiguity and incomplete source without showing a false success.
- Ordinary app permissions are unchanged; test-only minimal PG18 fixtures now include `invoice_lines.product_id` and the already-existing ordinary app SELECT privilege.
- **No new SQL migration, no journal writer, no refund payout, no source history rewrite, no merchant stock mutation.** SQL275/276 and all prior immutable journal receipts remain intact.

## Local engineering acceptance

| Test | Result |
|---|---|
| GL05Q–X + GL05Z/AA/AB focused source/journal tests | **42/42 PASS** |
| Isolated real PostgreSQL18 GL05L integration | **1/1 PASS**, including document source valid; restocked quantity mismatch; 2-line doc with only one real physical line; ambiguous original SALE fail closed |
| GL05Y restricted full physical reversal PG18 | **1/1 PASS** |
| GL252 chart/backend/Owner read and missing-invoice guard PG18 | **1/1 PASS** |
| Full TypeScript, Vite/Web and Fastify/API build | **PASS** |
| Dockerfile.pilot exact-source labelled build | **PASS**, OCI revision `b2ffdf53165b80224cc453153f895133955b7d4f` |

All synthetic documents were in disposable isolated PG18 databases. Live merchant finance was not modified.

## Verified Production release

Guarded image-only deployment from `scripts/gl05ab-partial-source-image-only-release.mjs` and `ops/releases/gl05ab-partial-source-b2ffdf53.image.yml`:

- `GL05AB_PARTIAL_SOURCE_IMAGE_DRY_RUN_PASS` and `GL05AB_PARTIAL_SOURCE_IMAGE_RELEASE_PASS`. New app **healthy**, Storefront parity PASS, anonymous Owner GET HTTP401 and G07/G08 global routes HTTP404/OFF.
- All **61 existing Compose overlays preserved**; now **62** including the app image. Commerce restricted writer, secure credential-only overlay, other service/env fields and PostgreSQL container unchanged. The previous working `ozzyl-billing:gl05aa-cumulative-cost-a9bbc9a-20261206` image retained for rollback.
- Canonical immutable migrations still **262/262**, latest `276_gl_cogs_reversal_journal_readback_readonly.sql`; no migration attempted. Repeat release dry-run: `alreadyLive=true`, `productionChanged=false`; backup and app/DB health checks PASS.
- Live read-only census: 16 invoices, 1 SALE stock movement, **0 booked original COGS journal, 0 GL journals/audit, 0 Return/Partial Return physical documents, 0 recorded refunds, 0 payouts**. Normal app cannot POST original COGS or INSERT GL journals; no synthetic merchant source inserted.

## Remaining scope — GL-05 still PARTIAL

GL262 **immediate invoice** and GL269 **original COGS** restricted writers explicitly reject tracked orders. Therefore this patch is **physical source reconciliation**, not tracked COGS posting certification. A safe tracked/partial financial implementation will require a source-authenticated tracked original booking, document-scoped immutable partial adjustment journals with cumulative booked-cost caps, historical map/period and exactly-once/source-digest guards, plus independently reconciled money/credit and real merchant acceptance. None were enabled by this release.

Maintain financial integrity and the default-off Commerce policy; no approval, staging or second VPS gate was added.
