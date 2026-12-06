# GL-05AE — Tracked Original immutable journal/audit readback

**6 December 2026** · **TESTED_SOURCE_CANDIDATE / NOT_PRODUCTION_ADMITTED** · PostgreSQL 18 isolated QA. This slice complements GL-05AD's restricted atomic original Invoice/COGS pair and does not post money.

## Source kind separation

Existing GL270 `g17_cogs_journal_reconciliation` and GL276 `g17_cogs_reversal_journal_readback` only recognize legacy immediate retail journal kinds `INVOICE_ISSUED` / `SALE_COGS_VERIFIED`. GL-05AD's tracked physical handover journal kinds are `TRACKED_INVOICE_ISSUED` / `TRACKED_SALE_COGS_VERIFIED`. Pretending a legacy receipt proves a Tracked Order would incorrectly admit its COGS reverse.

- Added `ops/finance-candidates/gl05ae-tracked-original-journal-readback.candidate.sql`, **NOT** in canonical `src/migration-manifest.ts`. The new `g17_tracked_original_journal_readback` function is Owner/shop-scoped, SECURITY DEFINER, STABLE and **read-only**. It reads the two exact stored source-kind journals (by immutable invoice UUID), verifies the GL257 receipt SHA256 reconstruction, journal line sides/amounts/account kinds, source audit linkage, local accounting date, legacy collision counts, and tracked pair cardinality. Ordinary app has only EXECUTE on this specific reader, not on any source writer or journal DML.
- `src/retail/gl-tracked-original-journal-readback.ts`: bounded typed result, strict classifier (PAIRED_POSTED_RECEIPTS_MATCHED / NO_TRACKED_JOURNALS / LEGACY_ONLY_NO_TRACKED_JOURNALS / INCOMPLETE_OR_SOURCE_CONFLICT). A complete pair is not a verified historical physical source replay; it supplies **stored original COGS amount** only.
- `src/retail/gl-return-cogs-source.ts`: optionally includes `trackedJournal` in existing Owner Return Review **only if the exact SQL function exists** (capability detection via `to_regprocedure`). Without the SQL candidate (the current Production state), result is `null`, old GL270/276 reader and all existing Return cost blocker/posting rules continue unchanged. Tracked paired receipts do **not** set `canPostJournal=true`, do not replace legacy booked original proof, do not certify partial reversal or settlement.
- `web/retail/GLReturnCogsSourceReview.tsx`: validates and displays the separate matched/blocked Tracked journal result. Says original physical evidence not recomputed, Partial Return/settlement/Inventory Asset still unverified.

## Actual local acceptance (disposable PostgreSQL 18)

- GL05AE + GL05AC/GL05Q/GL05Z focused tests: **50/50 PASS**. Covers legacy-only rows, missing journals, incomplete pair, wrong source kind/ID/amount/date/digest/audit, forged journal UUID, false receipt verification, and no posting admission.
- Real native PostgreSQL 18 GL05L: **PASS** with authentic GL05AD 1-line and 2-line physical handover + COGS journal receipts. Before posting: NO_TRACKED_JOURNALS; legacy invoice: LEGACY_ONLY_NO_TRACKED_JOURNALS; both original journal and audited COGS posted: PAIRED_POSTED_RECEIPTS_MATCHED with original cost 80 minor units. After posting, Owner and ordinary app read via tightly scoped SQL; cross-shop denied. Separate invoice-only journal created inside a transaction: INCOMPLETE_OR_SOURCE_CONFLICT, then transaction ROLLBACK produces no orphan journal. Existing Return source remains BLOCKED because **Return COGS adjustment writer not available**.
- GL05Y native PG18 full reversal regression: **PASS**; GL chart/period Owner integration: **PASS**; full TypeScript/Web/API build: **PASS**.
- The live Production database **was not migrated** by this task, and no merchant money was posted.

## Production boundary / next admission

GL-05AE SQL is not a registered migration; production remains at **262/262** (latest GL276) until a separately audited forward-only migration. The currently live app is an OPS01 Settings image, not this local GL05AE source. Previous GL05AC/GL05AD preview/QA and OPS01 Commerce credential overlays were not altered.

**Remaining GL-05: PARTIAL.** First, construct a document-scoped **Partial Return COGS adjustment** source guard with cumulative half-up original cost ceiling, original paired booked journal, physical restock proof, immutable exactly-once source identity and no duplicate financial outflow. The GL05AE stored receipt alone is not a substitute for these checks. Then perform a pinned migration/admission, retained rollback and genuine merchant acceptance before any app writer access. No external reviewer certification requirement is introduced.
