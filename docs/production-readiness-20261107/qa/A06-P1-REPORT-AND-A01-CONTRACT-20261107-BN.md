# Agent 06 — P1 Report Reconciliation and A01 Partial-Return Handoff

**Date:** 2026-11-07 (Asia/Dhaka)
**Worktree:** `/data/pos/ozzyl-billing-golive-a06-20261107`
**Agent branch:** `agent/a06-report-reconciliation-20261107`
**Starting SHA:** `554306b62164551f62d0a56834b151472b1790cc` (base RC `816afcd5124b7e63dfc08993df8a8a21c49ffd5d`)
**Change scope:** Customer History, owner Sales Report/CSV, event display, read-only projection/QA only; no Agent 01/02 backend/schema/stock edits, migration, production data, merge, push or deploy.

## A03 P1 defects resolved in this candidate

1. **Customer History REFUNDED/VOIDED confusion:** history count formerly counted only active `POSTED` invoices while the list included returned/voided invoices. Refunded rows displayed `বাকি 0` instead of clearly labeled return; current-cash status and original payments were mixed. New history count includes all statuses, with `postedInvoiceCount`, `refundedInvoiceCount`, `voidedInvoiceCount`; each row explicitly shows `REFUNDED`/closed and `dueMinor=0`, recorded refund, noncash credit, or active remaining due. Owner statement separately shows original gross issued, active sales, historical collections, recorded refunds, noncash credits and all-time current dues. Existing `summary.totalMinor`/`paidMinor` remain original POSTED-only compatibility fields; original `invoiceCount` now means actual all-status history. Cashflow is a **recorded** net, not external settlement.
2. **Late-date refunds missing in Sales CSV:** `/reports/export.csv?from=D2&to=D2` now includes `REFUND_RECORDED` row on D2 even when the invoice was issued on D1. It also includes `COLLECTION` on payment event date and `CREDIT_ADJUSTMENT` on credit event date. Source invoice `ISSUED_INVOICE` rows are still restricted to the issue date, with original ten fields in the same positions, plus appended `Row Type`, event local date, per-kind movement columns, method and event ID. The invoice snapshot's collected/refund header now says **invoice lifetime**: never sum lifetime fields with period movement fields. Sum only `Collection Event` and `Refund Recorded Event` for period cashflow. Credit adjustments are noncash. The separate owner `events.csv` remains available, also showing expense payments without presenting them as sales. Both exports are owner-only, one read-only REPEATABLE READ snapshot, 10,000 combined CSV row cap, spreadsheet-safe and no-cache.
3. **Main owner report reconciliation:** additive fields `grossIssuedMinor` (issue-date POSTED+REFUNDED, excluding void), `creditAdjustedMinor` (return event date, NONCASH) and `outstandingMinor` (current all-time POSTED receivable). Existing `totalMinor` stays issue-date current POSTED sales, `collectedMinor` stays payment-date, `refundRecordedMinor` stays refund date, `recordedFlow.netMinor = collected - refund`; expenses remain a separate owner-only report/export, and manual refund recording NEVER asserts provider settlement.
4. **Receipt:** previously fixed consistent read-only REPEATABLE READ receipt projection stays unchanged. Original invoices/payments/lines/audit and report-event source remain immutable; the reporting fix changes only projections.

## Money and projection contract to A01/A00

Read-only review of **A01 candidate** `334c1cadfbac9a898ebdf3043fa495f6c65475ef`, `docs/production-readiness-20261107/qa/A01-FULL-RETURN-20261107-BN.md`:

- A01 supports `FULL_RETURN` for partially paid and even partially delivered orders **only if all delivered goods are received/inspected**. This is a terminal **full** return: original total fully credited, only actual paid sum manually refunded if >0, invoice status `REFUNDED`, due=0; zero-paid return creates NO fictitious refund record. Migration 026 is A01-owned and not included here. Partial item/quantity credit with remaining invoice ACTIVE is **still unsupported** and must not be advertised.
- **Projection equation for an eventual nonterminal partial return (requires A01 decision and schema):**
  `adjustedTotal = originalInvoiceTotal - SUM(nonCashCreditEvents)`;
  `netReceived = SUM(originalPaymentEvents) - SUM(recordedRefundEvents)`;
  `outstanding = adjustedTotal - netReceived`, only for `status='POSTED'`. For terminal refunded/voided invoices outstanding is 0, but original payment/refund evidence remains in history. This candidate's `customerInvoiceFinancialView` guards unsafe money/credit>total/refund>paid/negative due, and current customer/owner SQL sums the committed credit/refund source. No assumption that recorded manual outflow equals PSP settlement.
- **Request for A01 before implementing bounded partial item return:** confirm a single immutable event contract with `shop_id`, return/event ID, `invoice_id`, `invoice_line_id`, exact credited poisha, refund poisha (which may be 0), `recorded_at`, actor/reason, and separately proven inspected stock restock. Define whether one invoice may have multiple events, and guarantee stable once-only idempotency and cash record uniqueness; existing `refund_records` unique per invoice and `invoice_order_returns` unique per invoice will need coordinated *additive* changes by A01/A00 if multiple partial returns are accepted. Do not repurpose full-return tables by rewriting old money or making dummy refund rows.
- **A01/A00 integration gate:** verify `FULL_RETURN` partially paid and inspected receipt against this A06 projection after migrations 025+026; specific all-zero-paid return should have credit but **0** refund count/outflow; report original gross must remain, current dues 0, refund/credit on event dates; partial quantity case remains NO-GO until A01 writes a new approved contract. Review `src/app.ts` conflicts with A00/A02 explicitly and rerun tests on frozen integrated SHA.

## Executed acceptance evidence — this Agent06 update

| Command | Result | Evidence boundary |
|---|---|---|
| `npx tsx scripts/verify-a06-report-qa.ts` | **135 PASS / 0 FAIL / 4 SKIP** (139 tests in 46 files); exit 0 | Strict localhost synthetic random `ozzyl_r08_qa_<random>` on `127.0.0.1:55492`; 21 migrations applied then replayed 0 changes; two tenants, owner/cashier 403, foreign RLS empty, concurrent refund/report snapshot, payment/credit/due, 2e12 poisha, receipt, rollback/idempotency; disposable DB dropped. Backup/restore test: 28 tables, 22 FORCE RLS, synthetic expense fingerprint PASS. NOT a production restore. |
| `OZZYL_RETAIL_BROWSER_QA=ux npx tsx scripts/verify-retail-qa.ts` | **5/5 local Chrome PASS**, R01 1/1 PASS, restore PASS; exit 0 | Real localhost web/API with disposable PG; checkout/customer history, refund receipt, owner report, stock, mobile. Not live human/device UAT. |
| `npm run typecheck` | PASS, 0 TS errors | Prior to last UI change; `npm run build` reruns tsc and PASS afterwards. |
| `npm run build` | PASS | Vite, TypeScript and Fastify bundle. Existing >500-kB frontend chunk warning only. |
| `npm run test:ops` | **18/18 PASS**, 0 SKIP | Unit tests only; not a live R2 restore. |

Native cross-date fixture: D1 invoice/payment 10,000 poisha, D2 refund record 10,000; Sales CSV on D2 contains one `REFUND_RECORDED` with **no** false D2 `ISSUED_INVOICE`. Typed D2 CSV movement sums match owner report. Customer history identifies original refunded invoice but due=0 and refund 10,000. Another tracked full return creates separate noncash credit 10,000 and actual recorded refund 10,000; concurrent same-key replay counts each once. VOIDED original payment stays in historical collections. Separate partial-paid order 4,800/1,300 shows outstanding 3,500 with refunded/voided predecessors preserved. Exact 2,000,000,000,000-poisha return and concurrent HTTP report-vs-commit pair pass a consistent pre/post state check; **controlled lock/commit-ack-loss matrix is still open**.

**Recorded QA failures and resolution:** initial parallel 139-test invocation was 127 PASS / 8 FAIL / 4 SKIP due PostgreSQL `40P01` deadlocks between independent test files sharing a disposable DB; serial isolated runner added, without changing runtime lock/retry logic. Initial browser run was 2 PASS / 1 FAIL due removed old `রিফান্ড রেকর্ড সংখ্যা` metric; restored metric and reran all 5 Chrome tests PASS. These failed attempts remain disclosed, not counted as passing runs.

## Remaining blocked acceptance

1. P0 **item-wise** partial return retaining remaining active invoice, stock receipt and per-event ledger: A01/A00; Agent06 does not write this feature.
2. Independent A03/A04 final integrated exact-SHA test, deliberate lock/unknown-commit resilience, F5 alternate DB writer audit, bounded p95 load measurements.
3. Four explicit gated SKIPs (audit/media/specialized/Chrome-matrix optional suites) are not PASS; current 5/5 Chrome UX is a different scoped set.
4. Live UAT, actual POS58/80/scanner, fresh encrypted production DB+media R2 backup and independently checked restore, rollback and signoff: not done by Agent06.

**A06 verdict:** P1 Customer History and Sales CSV event-date defects fixed in isolated candidate. **LOCAL REPORTING PASS / FULL PRODUCTION GO NOT CERTIFIED**. A00 owns integration, merge and deployment.
