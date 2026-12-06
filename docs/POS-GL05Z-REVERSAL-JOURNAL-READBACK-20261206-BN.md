# GL-05Z — Actual immutable COGS reversal journal readback (SQL276)

**Date:** 2026-12-06 (Asia/Dhaka). **Status:** VERIFIED_LOCAL / PRODUCTION_ADMISSION_BLOCKED_BY_SQL275. **Source image SHA:** `def208db0c70c0c79ad2fab0f35c3e585bbad01d`. **Base Main:** `37976060e91e6f49a50287ad9f7f66e0e6b03d35`.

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

## Actual Production admission blocker — do not bypass

At latest read-only check, Production has **260 immutable receipts**, ending `274_gl_full_immediate_cogs_reversal_restricted.sql`; app `ozzyl-billing:gl05y-full-cogs-reversal-719db31a-20261206` remains healthy. Concurrent OPS01 owns source **SQL275** (`275_inventory_owner_module_preference.sql`) but it is **not yet admitted**.

`node --import tsx scripts/gl05z-gl276-owner-socket-admission.mjs --dry-run` safely returns **`GL276_SQL275_PREREQUISITE_NOT_ADMITTED`**, no mutation. Source-pinned image release dry-run returns **`EXPECTED_GL276_MIGRATION_BOUNDARY`**, no deployment. These are **expected fail-closed results**, not PASS of migration admission.

After OPS01's own approved canonical SQL275 admission and readback establishes **261/261**, only then may the GL05Z owner-socket checksum-guarded SQL276 migration perform **261→262**. Once SQL276 and privilege readback pass, use the canonical `ops/releases/gl05z-reversal-readback-def208db.image.yml` and guarded image-only script `scripts/gl05z-journal-readback-image-only-release.mjs`. No unrelated feature switch, PG container, bank/cash writer or merchant data should change. The previous GL05Y image remains available for image rollback, while schema is forward-only.

**Do not claim SQL276 installed, GL05Z LIVE, merchant reversal UAT or GL-05 financial completion before verified postflight.** OPS01 SQL275 ownership and restricted writer custody must remain separate.
