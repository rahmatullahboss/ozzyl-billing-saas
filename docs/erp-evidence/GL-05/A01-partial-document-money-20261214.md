# GL05AI — Document Credit/Refund vs Restocked COGS (read-only)

Repository Ozzyl POS, base Main `bdf041817fb6d13c0186326f762dc1b2675ee16a`. A01/A00.
Goal: join each immutable Partial Return document's credit, line-credit total, recorded refund and refund channel to its exact previously proven restock quantity and restored historical COGS, without conflating cost with refund money.

- `src/retail/gl-partial-return-document-money-sql.ts`: authenticated Owner/shop scoped PostgreSQL SELECT for document money, credit line sum, restocked physical lines, original refund event reference, timestamp and method, limited 501.
- `src/retail/gl-partial-return-document-money.ts`: strict bounded invoice/document source parity, unique doc/refund references, 500-row cap, chronological UTC proof, no partial-only/full/legacy mixing, channel breakdown, original tracked paired receipt, physical cost coverage and cumulative exact totals. Blocks mismatches and hides monetary totals on failure.
- `src/retail/gl-return-cogs-source.ts`: integrates money + physical review in same authenticated, repeatable-read Owner transaction, no writer or migration.
- `web/retail/GLReturnCogsSourceReview.tsx`: mobile document breakdown (credit, recorded refund, original physical cost, difference) and strict response verification, never labels money difference as receivable offset or completed settlement.
- No source-independent bank/mobile payout, Inventory Asset numeric reconciliation or GL journal adjustment is certified. No change to existing automatic posting, balance sheet, account mapping, settlement or GL historical source; posting stays OFF.
- `tests/gl05ai-partial-document-money.test.ts` + GL05AF: 13/13 PASS, including 27 independently named bad-source cases.
- `scripts/gl05ai-partial-money-pg18-qa.mjs`: full PG18 canonical migration 328/328 and replay, real synthetic document/line/refund SQL SELECT and invoice/shop RLS; actual journal counts unchanged.
- Browser `browser-tests/gl05af-return-cost.config.ts`: 4/4 PASS on 390px Chrome including forged credit/rebate rejection; regression UUID validation fixed before release.
- TypeScript, Web, API build PASS after source edits. REST09B source file included as a previously Main-merged unactivated pure helper, with explicit allowlist; no Restaurant stock deduction or GL posting activated.

Pending actual accounting: separate source-locked return journal adjustment writer and accounting-period cutover, externally verified money settlement and merchant UAT. A new Android package was not built. Do not claim this is already posted or settled.
