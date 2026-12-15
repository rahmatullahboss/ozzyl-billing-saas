# GL-05AT-RS — Partial Return refund evidence and zero-variance cash shift correction

**Date:** 2026-12-15. **Base Main:** `61b522c18959496eb687ca8754d2623e66fb4dd3`.
This is a read-only Owner financial review and a conservative cash-source SQL correction, not an AR/Tax/COGS or bank settlement writer.

## Existing source and specific correction

The GL05V/GL05W Owner reader already compares recorded cash refunds with physical Owner-issued `cash_refund_payouts`, linked drawer events and shift close counts. However, `returnCashShiftCloseSourceSql` previously called a CLOSED shift `CLOSED_MATCHED` when its mathematical variance was consistent **even if nonzero**. The corrected SQL additionally requires `sh.variance_minor=0`. A counted shift with cash shortfall/surplus now contributes to the **invalid shift** count, which the source assessment treats as a conflict. This makes false positive cash-close claims less likely; no database mutation, migration or historical records are touched.

## New source-only reconciliation

- `src/retail/gl-partial-refund-settlement-triage.ts`: derives an Owner-return evidence status from existing GL05AI immutable document money + same snapshot GL05Q sources. Verifies each recorded refund ID/method and amount, document↔channel counts/totals, original paid/collected consistency, internal cash payout receipts, zero-variance closed cash shift counts, and unsupported exchange/full/legacy overlap. Miscount, duplicate document, forged channel/amount or shift variance yields **BLOCKED** with no financial totals, never a false payout.
- Carefully distinguishes no refund recorded, cash refund not actually paid, internal cash payout with open shift, internal closed drawer but **no independent cash handover proof**, manual bank/mobile recorded with no independent provider receipt, and mixed refund channels.
- Every state asserts `independentRefundSettlementVerified:false`, `cashExternalHandoverVerified:false`, `bankOrMobileStatementVerified:false`, `cashDrawerJournalPosted:false`, `canPostJournal:false`. A recorded method is not an externally settled refund; a cash shift close is not the final receipt/handover.
- Reuses the existing Owner-authenticated `/accounting/return-cogs-source/:invoiceId` read-only `REPEATABLE READ` transaction; does not create an API endpoint, a new normal-app permission or a SQL migration.
- `web/retail/GLReturnCogsSourceReview.tsx`: strict response validation against report's document money, channel, cash-payout and shift counts. Adds a compact Owner-only *Refund Evidence & Next Action* panel with actionable, explicit Bengali descriptions, separated from read-only due/tax and physical COGS. A forged `true` settlement or journal flag makes the entire response invalid. No disburse/post button is introduced.

## QA

- `tests/gl05at-rs-partial-refund-settlement.test.ts`: cash recorded but not paid, cash drawer open, variance/conflict, clean internal close that does NOT imply independent settlement, bank/mobile/mixed methods, no refund and forged proof.
- `scripts/gl05at-rs-cash-variance-pg18-qa.mjs`: random disposable `postgres:18` on Docker `--network none` without published ports. Executes the actual GL05W query against synthetic closed zero-variance, closed **50 minor variance**, open shift, tampered drawer and another tenant. Exact `GL05AT_RS_PG18_CASH_VARIANCE_PASS` recorded; Production remains untouched.
- Combined GL05Q/GL05AN/GL05AS/GL05AT/GL05AT-TX/GL05AT-RS regression: **74/74 PASS**. Chromium mobile 390px/desktop 1280px Owner screen and forged response: **11/11 PASS**. Full `tsc --noEmit`: PASS. `npm run build` Web+API: PASS. GL05AT-RS isolated PG18 variance: PASS. Storage gate: HEALTHY at 119.13 GiB / 8.41% free. No Production write performed during this QA.
- Source-only readback is not a certified bank transfer, independent cash count, posted GL entry, approved tax adjustment or complete inventory reconciliation.

## Still held behind separate finance admission

- GL05AM private physical COGS journal has prior isolated PostgreSQL tests; production installation and accounting period/source-lock/admission remain held.
- A tax-bearing G16 Partial Return does not yet have a certified Revenue/VAT credit split. Do not infer allocation from original tax snapshot, original amount, or bank method.
- Independent Cash handover and bank/mobile provider settlement receipts, compensating AR/Revenue/Tax journal and exact financial close/audit reconciliation remain separate gated work.
- REST-09's reserved migrations 343–348 remain untouched. No new numbered migration.
