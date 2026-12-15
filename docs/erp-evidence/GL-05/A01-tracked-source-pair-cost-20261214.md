# GL05AJ — Tracked Original COGS Cost Source Reader (read-only)

**Base:** Main `d5a9581930f1cea184401717580b0cb36c31a685`. A01 Owner return evidence review. This slice is source classification only, no GL journal writer or financial migration.

Problem: Aggregate Return cost assessor required legacy immediate `SALE_COGS_VERIFIED` journal even when invoice was Tracked, despite SQL340 producing independently audited `TRACKED_INVOICE_ISSUED` + `TRACKED_SALE_COGS_VERIFIED` receipt pair. A valid tracked partial restock could be falsely marked BLOCKED.

Fix: branch on immutable `invoiceTrackedOrder`. Legacy immediate continues to require its original booked COGS/audit. Tracked requires **no legacy collision** and exact paired tracked journal receipt (matched status, invoiceId, SHA256 receipts, no blockers, same historical original source cost). Fails closed on absent/half/unaudited/tampered pair or missing physical sale, refund, or Return evidence. The positive state is **READ-ONLY COST CANDIDATE**, never original posting permission or source-locked partial journal eligibility.

Focus: `tests/gl05aj-tracked-original-cost-source.test.ts` includes valid paired receipt and missing/corrupt/legacy conflicts; GL05AB historical fixture upgraded to correct tracked pair. `tests/gl05q-return-cogs-source.test.ts` and GL05AI parity unit tests pass; actual stored pair PG18 SQL340 receipt and RLS were verified by GL05AG/GL05AH. No migration, chart mapping, bank payout, settlement, Inventory Asset posting, or Android native code.

Final release must require exact Main and previous GL05AI image, existing paired DB+media restore freshness younger than 12 hours, source file allowlist, build artifacts and 328/328 historical SQL checksums, exact Compose environment, app-only update and unauthenticated 401 checks. No owner-backed merchant posting on this release.

**Pending separate work:** original tracked private journal writer remains inaccessible to normal app; partial Return GL debit/credit reversal, revenue/receivable adjustment, independent payout reconciliation and actual merchant acceptance not done. No unreviewed retroactive journal.
