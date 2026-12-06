# GL-05AD — Tracked Order original Invoice + COGS journal, atomic candidate

**৬ ডিসেম্বর ২০২৬ (Asia/Dhaka)**। Status: **TESTED_CANDIDATE / NOT_PRODUCTION_ADMITTED**। Source task branch: `task/gl05ad-tracked-original-restricted-writer-qa-20261206`; reconciled on OPS01 current Main. GL-05 remains **PARTIAL**।

## কেন প্রয়োজন

GL262 ও GL269-এর existing original writer কেবল **non-tracked immediate retail** সমর্থন করে। GL05AC Tracked Order-এর original source-কে read-only যাচাই করেছে। GL05AD-এর কাজ সেই প্রমাণ থেকে **শুধু physical handover শেষ হলে** প্রকৃত Revenue/Receivable ও Inventory Asset/COGS-এর balanced ledger তৈরি করা—reservation-এ নয়।

## নতুন code (শুধু candidate, live schema নয়)

- `ops/finance-candidates/gl05ad-tracked-original-source-guard.candidate.sql`: DB owner session-validated, source-pinned guard। Shop+Invoice, POSTED/not voided, amount/payment parity, zero Return/correction, PCS/fully delivered/stock tracked/zero outstanding reservation, one exact physical handover per line, branch/location/cashier/actor consistency, one SALE movement + one G16 location event, historical COGS opening/PO-GRN proof এবং signed numerical asset delta পুনরায় পরীক্ষা। সব physical events একই Dhaka accounting day-এ হতে হবে। Mixed MUS, serial, pharmacy, nonstock, partial/multi-day handovers fail-closed। Snapshot current catalog WAC থেকে নেয় না।
- `ops/finance-candidates/gl05ad-tracked-original-writers.candidate.sql`: `g17_post_tracked_invoice_engine`, `g17_post_tracked_cogs_engine` এবং **`g17_post_tracked_original_pair_engine`**। Pair একই PostgreSQL statement/transaction-এ দুটি immutable audited journal রাখে; COGS/Chart/period failure হলে আগে লেখা Revenue journal-সহ পুরো statement rollback। পৃথক actor/session/tenant guard, advisory serialization, uniqueness, immutable source digest, receipt replay।
- Journal source kinds: `TRACKED_INVOICE_ISSUED` ও `TRACKED_SALE_COGS_VERIFIED`; existing immediate retail `INVOICE_ISSUED` এবং `SALE_COGS_VERIFIED` অপরিবর্তিত। New journal effective day হলো verified handover's Dhaka day; original invoice issue date নয়।
- SQL candidate `MIGRATION_FILES`-এ নেই, `sql/277...` হিসেবে admitted নয়। `ozzyl_app` ও PUBLIC-কে কোনো function EXECUTE, journal SELECT/INSERT/UPDATE/DELETE বা API posting access দেওয়া হয়নি। Candidate creation শুধু functions সংজ্ঞায়িত করে; merchant journal INSERT করে না।

## Actual isolated PostgreSQL 18 acceptance

`tests/gl05l-cogs-post-pg.integration.test.ts`-এর disposable DB-তে real GL257/260/262/269/276 schema ও source-specific G16 handover chain-এ:

| Scenario | Verified result |
|---|---|
| ১-line fully delivered, exact G16 location event, approved original cost | **Revenue journal 800 + COGS journal 80** (minor units), each balanced and source-audited |
| Closed accounting period | **40001 denied**, no original journal created |
| COGS account disabled while Revenue valid | Pair **entirely rolled back**, zero original journal/audit |
| Two concurrent authenticated Owner pair requests | Exactly one first post + one exact replay; **two total journals/audits**, no duplicates |
| Historical original invoice, cost version, payment, handover qty/branch, SALE movement or refund tampering | 40001/23514 fail closed; immutable journals never updated |
| Foreign shop, anonymous/ordinary app access | 42501 / no function EXECUTE; app journal DML denied |
| Two invoice lines sharing one handover, only first physical movement present | **No journal**; when both original SALE/COGS sources added, atomic pair posted and replayed |
| Existing GL05Q/GL05Y/GL05Z / chart QA | Remain isolated, unchanged |

Regression acceptance on candidate: **GL05AC/Q/Z focused 46/46 PASS**, **GL05L native PG18 1/1 PASS**, **GL05Y restricted original reversal PG18 1/1 PASS**, **GL chart Owner/read API PG18 1/1 PASS**, full TypeScript/Web/API build PASS.

## Actual Production boundary (read-only verified)

Existing Production: GL05AC source-pinned image `ozzyl-billing:gl05ac-tracked-origin-2ddc8481-20261206` healthy; schema ledger **262/262** with last SQL276. Live census: 16 invoices; 1 SALE stock movement; **0 original COGS journals, 0 GL journals, 0 GL audit rows, 0 Return/Partial docs, 0 recorded refunds, 0 payouts**. Normal app cannot execute original COGS posting or insert journals. **GL05AD candidate was never loaded to Production and no merchant financial row was posted.**

OPS01/G07/G08 pilot and Commerce restricted credential overlay must remain untouched. There is no external certification or reviewer gate; these are technical posting integrity boundaries.

## Remaining before Production admission

1. Reconcile the new journal kinds with source-independent GL270/271/272/273 and GL05Z readback so a posted Tracked original is recognized, but cannot be mistaken for legacy immediate or a verified partial Return reversal.
2. Complete source-verified refund credit and partial reversal adapter with an exact original booked-cost ceiling, posting periods and immutable source/replay receipt.
3. Run independent native PG18 positive/negative security/ledger acceptance on the **exact final migration candidate**, source checksum and safe migration admission. Add final `277` only after that review and update guards to expect the new count, with unchanged Production data and rollback image.
4. End-to-end genuine merchant source acceptance once an actual eligible transaction exists, without synthetic merchant postings.

This is substantive new accounting code and tested QA, **not** a statement that the live GL-05 financial writers are active.
