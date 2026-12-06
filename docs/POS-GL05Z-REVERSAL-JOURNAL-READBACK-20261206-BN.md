# GL-05Z — Actual immutable COGS reversal journal readback (SQL276)

**Date:** 2026-12-06 (Asia/Dhaka). **Status:** LIVE_VERIFIED / RESTRICTED_READ_ONLY_PRODUCTION. **Source image SHA:** `def208db0c70c0c79ad2fab0f35c3e585bbad01d`. **Base Main:** `37976060e91e6f49a50287ad9f7f66e0e6b03d35`.

## Why this is needed

GL05Q–Y built restricted original/full COGS functions and reviewed source cost, but Owner Return Review still rendered a constant `postedReversalJournal:false` and `journalReceiptDigestReplayed:false`. That would incorrectly claim an actual GL05Y reversal was **not posted** if an authorized owner-scope executor ever applied it. GL05Z replaces that false constant with actual database evidence. This is read-only reporting, **not permission to post**.

## Implemented

- Forward-only `sql/276_gl_cogs_reversal_journal_readback_readonly.sql`: `g17_cogs_reversal_journal_readback(shop,invoice)`, Owner-session and shop-authorized, `STABLE SECURITY DEFINER`, grants normal app **EXECUTE only on this constrained SELECT function**, no journal table DML/SELECT grant. It joins the specific original `SALE_COGS_VERIFIED` journal, corresponding `JOURNAL_REVERSAL`, their immutable audit receipts and the invoice-scoped recorded refund journal count. It independently recomputes both stored `GL_DB_RECEIPT_V1` SHA256 receipts, checks reversed line snapshots and debit/credit equality, and never posts/rewrites any money or stock.
- `src/retail/gl-return-journal-readback.ts`: fail-closed status classification `READBACK_UNAVAILABLE`, `ORIGINAL_NOT_BOOKED`, `NOT_POSTED`, `POSTED_JOURNAL_RECEIPT_MATCHED` or `SOURCE_CONFLICT`. A posted status requires genuine original/reversal journals, exact receipt and source IDs, unchanged reversed lines, original and reversal audit and **one** recorded refund money journal. A mismatch becomes `SOURCE_CONFLICT`, never a false `POSTED`.
- Existing Owner `loadReturnCogsSourceTx` reuses one constrained readback query after invoice authorization. Existing GL05Q–X physical Return, custody, collection, cash method/shift and original COGS checks stay in place. `canPostJournal:false`, `refundMoneyReconciled:false`, `inventoryAssetBalanceReconciled:false` remain.
- `web/retail/GLReturnCogsSourceReview.tsx` displays actual journal status and receipt replay. It explicitly distinguishes `PARTIAL_ADJUSTMENT_WRITER_NOT_AVAILABLE`, `TRACKED_FULL_WRITER_NOT_AVAILABLE`, `TRACKED_ORIGINAL_COGS_WRITER_NOT_AVAILABLE`, `LEGACY_PARTIAL_OR_MULTIREFUND_WRITER_NOT_AVAILABLE` and the restricted legacy full source scope. A partial return is **never** treated as an entire original COGS journal reversal.
- The journal status confirms **stored journal + audit/receipt parity only**. It is NOT an independent physical restock attestation, bank/mobile payout, independent cash counting, settlement, full inventory asset balance reconciliation or a standalone source re-attestation after a Return.

## Verified tests (isolated/no production posting)

- `tests/gl05q-return-cogs-source.test.ts` and `tests/gl05z-journal-readback.test.ts`: **37/37 PASS**, including malformed UUID/digest/count/line/amount/reversal linkage, absent/not-posted/posted and partial/tracked split.
- `tests/gl05y-full-cogs-reversal-pg.integration.test.ts`: **1/1 PASS**, real isolated PG18 GL262/263/264/269/274 writer receipts plus SQL276 readback before original booking, before reversal, after concurrent exactly-once reversal; Owner/app readback and cross-shop/bypass denial.
- `tests/gl05l-cogs-post-pg.integration.test.ts` **1/1 PASS** and `tests/gl-chart-pg.integration.test.ts` **1/1 PASS**, using the same source-owned minimal PG18 QA fixture.
- `npm run typecheck` **PASS**, `npm run build` Web/Vite/API **PASS**. Exact-source `docker build -f Dockerfile.pilot` **PASS**, image `ozzyl-billing:gl05z-reversal-readback-def208db-20261206` OCI revision pinned to `def208db0c70c0c79ad2fab0f35c3e585bbad01d`.

## Actual Production release evidence — 2026-12-06

The source-owned prerequisite **SQL275** was admitted by OPS01 first (ledger **261/261**) without enabling G07/G08 shops. GL05Z `276_gl_cogs_reversal_journal_readback_readonly.sql` then passed guarded owner-socket admission and independently verified privileges: `GL276_ADMISSION_DRY_RUN_PASS`, `GL276_ADMISSION_PASS`, `GL276_ADMISSION_VERIFY_PASS`; exact checksum `07b4f981e06263c1169156ffd78f2fef8e1e2da85c451ac4dc05ac523a1e2b2d`; ledger **262/262**.

This is **only a read function**: constrained Owner-session read through `ozzyl_app` is permitted, ordinary app/anonymous/PUBLIC cannot post journal entries or invoke the restricted full reversal writer, and generic table DML/SELECT remains denied. No merchant financial row counts changed on admission; PostgreSQL container unchanged.

Instead of deploying the superseded GL05Z-only image, the fully tested combined GL05Z/GL05AA image `ozzyl-billing:gl05aa-cumulative-cost-a9bbc9a-20261206` (source SHA `a9bbc9a02f3c7d514a0566f809fb18321af572ab`) was promoted once by the guarded image-only release. App healthy, storefront parity, anonymous Owner 401, G07/G08 global 404/OFF, 59 prior Compose overlays preserved, PostgreSQL unchanged and rollback GL05Y image retained. Repeat release check returned `alreadyLive=true`, `productionChanged=false`.

Postflight read-only source census remains **0 original booked COGS journals, 0 Return/Partial Return, 0 Refund, 0 GL journal/audit**. Consequently this verifies the **readback function's schema and access** in Production but does NOT certify a real merchant reversal/settlement, partial source-backed journal writer or total Inventory Asset balance. Source-only PG18 replay tests were run on disposable databases. GL05 financial completion remains PARTIAL.

For current implementation, the source documentation is [GL05AA cumulative Return cost](POS-GL05AA-CUMULATIVE-PARTIAL-RETURN-COST-20261206-BN.md), the guardian is `scripts/gl05z-gl276-owner-socket-admission.mjs --verify`, and the deployed image-only release evidence belongs to `scripts/gl05aa-cumulative-cost-image-only-release.mjs`. OPS01 settings activation and commerce writer custody remain separate, default OFF.
