# Agent 3 — Source-First Reconciliation, Verified Delta and A00 Handoff
**Date:** 2026-11-23  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Canonical integration:** `integration/a00-final-complete-20261122@4bc3a5cfc1c6bab08db1870962e630827858719f`  
**Main at audit:** `24c48d494febcead61702c797c086e1fa6accb2c`  
**Isolated task branch:** `task/agent3-finance-refund-source-parity-20261123`  
**Code+test tip before this handoff document:** `81d4b88930e321789badf1bdaf197c3809c8fa47`  
**Decision:** **PARTIAL DELIVERY; verified source-read parity improvement; remaining original monetary posting work OPEN; A00 REVIEW REQUIRED; V1 RELEASE HOLD.**

## Source-first audit and ownership

Read `AGENTS.md`, `OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md`, and `A00-DIVERGENT-BRANCH-RECONCILIATION-20261123-BN.md` from A00 before classifying this work. Audited relevant `src/`, `web/`, `shared/`, `sql/`, `tests/` and `android/app/src/` source and prior handoffs, **without overwriting an existing working tree**.

GitHub comparisons confirm the following older FIN source is *ancestral to A00* (A00 behind each previous branch: **0**), not missing just because an old branch/PR is open:

| Previous branch | A00 commits ahead | Behind | Reuse decision |
| --- | ---: | ---: | --- |
| `task/final-agent-c-g10-finance-20261122` (original Agent C correction `fb7e9cd6`) | 55 | 0 | **ALREADY_IMPLEMENTED_AND_INTEGRATED** for its original manual noncash writer |
| `task/g16-fin-agent-c-settlement-20261121` | 382 | 0 | **SUPERSEDED_BY_NEWER_IMPLEMENTATION** wherever later original G16/Finance writer is present |
| `task/g16-fin-agent-c-20261120` | 547 | 0 | **SUPERSEDED_BY_NEWER_IMPLEMENTATION**; do not restore old SQL |
| `task/a00-final-physical-finance-20261121` | 417 | 0 | **ALREADY_IMPLEMENTED_AND_INTEGRATED** ancestor only; physical business acceptance remains separate |

At audit, A00 was **934 commits ahead of** `main`, **0 behind**. This establishes ancestry, **not** business-completeness certification. The historical `079_g10_non_cash_exchange_allocation.sql` / staged `102_g10_non_cash_exchange_allocation.sql` and `103_g10_physical_cash_split_evidence.sql` are QA source proposals; do not duplicate, register, or auto-apply them. The 110 A00 SQL candidates remain **UNNUMBERED/NOT_ADMITTED**; the original 87 registered source migrations and installed ledgers must remain untouched until A00 governance.

### Existing implementation reuse map

| Canonical source | Functionality actually present | Disposition |
| --- | --- | --- |
| `src/branch/g16-payment-correction-review.ts` + `src/order-delivery-routes.ts` + `web/retail/PaymentCorrectionReview.tsx` | Original owner review, snapshot, authenticated post, immutable compensation receipt; **MANUAL_BANK/MANUAL_MOBILE only**, including recorded-method reclassification | **IMPLEMENTED_BUT_QA_PENDING** for independent final-SHA acceptance |
| `sql/candidates/g16_payment_correction_non_cash_posting_UNNUMBERED.sql` + `g16_payment_method_reclassification_UNNUMBERED.sql` | Restricted original `invoice_payments` signed negative and equal negative/positive pair; no bank/provider or drawer event | **ALREADY_IMPLEMENTED_AND_INTEGRATED** in A00 source, **NOT_ADMITTED** |
| `src/branch/g16-finance-origin.ts`, `src/branch/g16-finance-original-posting.ts`, `sql/candidates/g16_finance_origin_guard_UNNUMBERED.sql` | Current branch/session/source identity and original money event guards | **IMPLEMENTED_BUT_QA_PENDING** |
| `src/retail/cash-refund-payout-routes.ts` + `sql/candidates/agent_c_g16_cash_refund_session_branch_UNNUMBERED.sql` + original restricted payout | Physically verified original cash **refund** into actual shift; **not** incorrect CASH collection correction | **IMPLEMENTED_BUT_QA_PENDING** for existing refund purpose |
| `sql/candidates/g16_original_manual_cash_adjustment_UNNUMBERED.sql` | Original `CASH_TOPUP`/`CASH_PAID_OUT` with shift and idempotency; **not** a CASH invoice-payment reversal | **ALREADY_IMPLEMENTED_AND_INTEGRATED** source, different transaction |
| `src/commerce/exchange-atomic-workflow.ts`, `exchange-canonical-writer-ports.ts`, `exchange-quote-repository.ts`, `web/commerce/G10ExchangeWorkspace.tsx` | Quote, preflight, original restricted G10 writer for limited legacy source, internal credit classification and historical receipts | **PARTIALLY_IMPLEMENTED**; ACTIVE replacement/upgrade/downgrade incomplete |
| `src/retail/purchase-routes.ts`, `web/retail/SupplierPurchases.tsx`, `src/branch/g16-supplier-return-finance.ts` | Original purchase payable, verified supplier cash/manual settlement, supplier return/AP/receivable and physical-cost evidence in supported scope | **IMPLEMENTED_BUT_QA_PENDING** for integrated original supplier lifecycle |
| `src/order-delivery-repository.ts`, `src/branch/g16-tracked-refund-allocation.ts`, `web/retail/RefundPaymentAllocation.tsx` | Canonical recorded returns/refunds and exact source allocations, no competing journal | **ALREADY_IMPLEMENTED_AND_INTEGRATED** source |
| `src/branch/g16-finance-report.ts`, `g16-finance-period.ts`, `g16-recorded-operating-result.ts` | Original branch/event-date totals, historical due, physical verified COGS, explicit UNKNOWN cost/operating result | **PARTIALLY_IMPLEMENTED** audited finance; *not* statutory/audited net profit |

## Agent 3 — 19-requirement genuine missing functionality matrix

**Classifications refer to executable A00 source, not live deployment.** One category per task, with explicit remaining work.

| Req | Classification | Exact source / evidence and remaining true delta |
| --- | --- | --- |
| 1 Manual noncash correction vs original journal | **IMPLEMENTED_BUT_QA_PENDING** | `g16-payment-correction-review.ts` + restricted SQL pair, Agent C `fb7e9cd6`, actual PG18 authenticated correction PASS; independent clean final-SHA still pending |
| 2 Wrong CASH payment amount | **GENUINELY_MISSING** | Existing CASH drawer payout/topup is **not** a source-linked invoice CASH amount correction; must bind original collection, shift and physical money disposition without fake payout |
| 3 CASH↔other method correction | **GENUINELY_MISSING** | Current `targetMethod` deliberately only `MANUAL_BANK`/`MANUAL_MOBILE`; implement only after evidence-backed original CASH source and shift authority |
| 4 Actual immutable compensation | **PARTIALLY_IMPLEMENTED** | `invoice_payments` negative or -old/+new atomic posting PASS for manual noncash; CASH and other originally supported methods not certified |
| 5 Cash drawer and shift parity | **PARTIALLY_IMPLEMENTED** | `g16-finance-origin.ts`, restricted refund payout and shift SQL exist; correction-specific source-linked drawer settlement remains OPEN |
| 6 Paid/due/refunded customer balance | **PARTIALLY_IMPLEMENTED** | Noncash source corrections, `g16-tracked-refund-allocation.ts` and reports reconcile; complete CASH/exchange chain not yet proven |
| 7 ACTIVE G10 Exchange settlement | **GENUINELY_MISSING** | `exchange-atomic-workflow.ts` and preflight exist, but no certified full ACTIVE original invoice+serial+money commit with both physical legs; coordinate Agent 2/1 |
| 8 Upgrade additional collection | **PARTIALLY_IMPLEMENTED** | Legacy fully-paid subset may post through original ports; actual ACTIVE serial/MUS upgrade and new payment/EMI correctness are OPEN |
| 9 Downgrade actual cash refund | **GENUINELY_MISSING** | Original restricted CASH refund authority exists for refund cases, but its safe G10 ACTIVE downgrade binding and real handover evidence are OPEN |
| 10 Internal exchange credit, no fictional cash | **PARTIALLY_IMPLEMENTED** | `exchange-financial-classification.ts`, `g10_exchange_allocations` candidate and refund writer source distinguish internal credit; final ACTIVE settlement not certified |
| 11 Cancellation/full/partial refund reversals | **IMPLEMENTED_BUT_QA_PENDING** | Original `order-delivery-repository.ts`, return writers, `refund_records` and `g16_refund_payment_allocations` exist; whole-stock/COGS/crossbranch signed scenario acceptance remains |
| 12 Supplier original purchase AP and settlement | **IMPLEMENTED_BUT_QA_PENDING** | `purchase-routes.ts`, supplier cash and manual settlement candidate SQL, `SupplierPurchases.tsx`; mixed supplier cohorts and role/rollback need final evidence |
| 13 Supplier return offset/receivable/refund | **IMPLEMENTED_BUT_QA_PENDING** | `g16-supplier-return-finance.ts`, `g16_original_supplier_return_UNNUMBERED.sql`, supplier cash/manual receipts; actual all-original source/warehouse WAC evidence pending |
| 14 Branch-specific revenue/collection/AP | **PARTIALLY_IMPLEMENTED** | `g16-finance-report.ts`, `g16-finance-period.ts` use original issue and event branches; full crossbranch supplier/exchange integrated proof OPEN |
| 15 Physical WAC/COGS attribution | **PARTIALLY_IMPLEMENTED** | `g16-recorded-operating-result.ts` verifies `stock_movements` + `cogs_stock_events`; opening/pack/serial certainty depends on Agent 1 |
| 16 Full/partial return cost reversal | **PARTIALLY_IMPLEMENTED** | Existing return/void cost evidence checks, cannot certify unsupported cost; Agent 1 final exact WAC/original receipt proof OPEN |
| 17 Audited net P&L | **PARTIALLY_IMPLEMENTED** | `g16RecordedOperatingResultTx` returns `auditedNetProfit:false`; unknown costs prevent exact result, expenses included separately; **no audited net P&L claim** |
| 18 Financial dates and historical customer/supplier balances | **PARTIALLY_IMPLEMENTED** | `g16HistoricalDueTx` keeps original event dates; new task patch fixes source-unallocated refunds being falsely counted exact; supplier lifetime parity still pending |
| 19 Remaining canonical Finance defects | **PARTIALLY_IMPLEMENTED** | New verified delta below; CASH/exchange/COGS/source signoff remain unclosed in Master Tracker |

**External acceptance blocked:** actual physical CASH payout/handback, signed merchant/device proof, Android/Bluetooth/receipt acceptance and applicable provider operations are **EXTERNAL_ACCEPTANCE_BLOCKED** even if source implementation is later complete.

## Exactly one genuine read-side integrity delta

A previously balanced `invoice.paid_minor` and total `refund_records.amount_minor` could be reported as source-verified while a **tracked** refund lacked exact original payment allocations. The canonical restricted return writer already aims to enforce attribution, but historical/imported or damaged rows still must not produce a fabricated verified report.

Changes on this task branch, **no duplicate money writer, stock writer, SQL migration, API route, UI screen or ledger**:

1. `src/branch/g16-finance-report.ts`: Detect refund allocation amount mismatch on an original tracked invoice, downgrade verified lifetime branch revenue to `INCOMPLETE`.
2. `src/branch/g16-finance-period.ts`: Historical opening/closing due becomes `unknown` when an already-recorded tracked refund lacks source allocations; condition is strictly `f.recorded_at < b.at` to avoid future events contaminating past periods.
3. `src/branch/g16-recorded-operating-result.ts`: Add `ORIGINAL_REFUND_ALLOCATION_INCOMPLETE` blocker; exact recorded operating result remains `null` rather than falsely verified.
4. `tests/g16-finance-period.test.ts`: Fail-closed unknown-due and exact cutoff source regression.
5. `scripts/agent3-refund-source-parity-pg18-qa.ts`: Dedicated actual-PG18 authenticated negative and restoration test. Deliberately synthetic superuser *historical-corruption fixture* (only on clearly named disposable `g16qa`) temporarily bypasses triggers for malformed historical source; **not** a new posting path or production workaround.

### Exact test evidence

All executed on isolated source checkout `/data/pos/ozzyl-agent3-finance-20261123`, a detached worktree created from this branch; older dirty A00 checkout at `/data/pos/ozzyl-a00-final-complete-20261122` (`src/retail/purchase-routes.ts` locally modified) was **not edited**.

- `node --import tsx --test tests/g16-finance-period.test.ts tests/g16-finance-report.test.ts tests/g16-recorded-operating-result.test.ts` — **10/10 PASS**, 0 fail, 0 skip (repeated on the final code + cutoff assertion, after doc handoff commit `10d3b823`).
- `npm run typecheck` — **PASS**, source after PG fixture timestamp fix.
- `npm run build` — **PASS** (Web/Vite + Fastify/esbuild; only existing chunk-size/comment warnings).
- Disposable PostgreSQL `postgres:18-alpine`, loopback `127.0.0.1:55691`, database `g16qa`, label `ozzyl-agent3-refund-parity-20261123` (stopped and auto-removed after testing):
  - `A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55691 node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts` — **87 original registered migrations + 110 QA-only candidate SQL PASS**; original ledger unchanged.
  - `AGENT_C_CORRECTION_DISPOSABLE_QA=YES AGENT_C_CORRECTION_PREINSTALLED_QA=YES G16_QA_PORT=55691 node --import tsx scripts/agent-c-g16-payment-correction-pg18-qa.ts` — **PASS** original manual noncash positive/negative journal, stale/role/tenant denial, refund cap, historical-date method attribution, immutable original, rollback, idempotency and concurrency; no fictional cash movement.
  - `AGENT3_REFUND_SOURCE_PARITY_QA=YES G16_QA_PORT=55691 node --import tsx scripts/agent3-refund-source-parity-pg18-qa.ts` — **PASS 2 named negative/recovery scenarios**, authenticated Fastify + real PG18: intentionally incomplete original tracked refund allocation results in INCOMPLETE finance, unknown due, null P/L; after adding exact original allocation in disposable fixture, finance source parity and historical due recover. Foreign-shop denial and no cash drawer events asserted.
- **No production SQL, payment, stock, provider, Android or main write. No complete-Finance claim.** The original correction assertions cover only permitted manual noncash methods; the new test proves report integrity for malformed historical data, not a new CASH adjustment or a genuine customer refund.

## A00 protected integration handoff

1. Re-fetch current `main`, A00 and this branch HEAD; compare exact changed files. If Agent 1/2 or another active agent changed the same finance reader after `4bc3a5...`, serialize integration and rerun affected tests, never overwrite.
2. Independent reviewer should verify refund allocation authority, original source constraints and any legacy refunds legitimately lacking allocations; confirm historical cutoff and revenue classification. The new synthetic-corruption PG test intentionally uses privileged fixture setup **only in an isolated disposable QA database**.
3. Check changed branch's focused test + real PG18 script on final clean source; obtain independent authorization. The existing 110 SQL are still QA-only and require A00's migration admission, installed-ledger audit and backup/recovery governance.
4. Continue real missing Agent 3 work: original CASH correction/method change with shift evidence, ACTIVE G10 settlement jointly with Agent 2, original WAC/COGS jointly with Agent 1, supplier/lifetime/accounting proof and audited net P/L. No silent V2 deferral.
5. A00 alone may merge this verified delta into integration after review; **do not independently merge advanced source to `main`, enable flags, apply live migration or deploy**. Maintain Master Tracker with this branch SHA, executed tests, remaining OPEN items and independent release NO-GO status.


## Continuation — Late refund allocation cannot rewrite a historical cutoff (2026-11-23)

**Verified genuine delta:** The previous refund-source parity fix filtered the original `refund_records.recorded_at < historical cutoff` but summed all source allocations, including allocations inserted **after** that cutoff. In real PostgreSQL 18, a refund recorded yesterday and source allocation recorded today caused yesterday's opening due report to become falsely `exactDueMinor:'0'` after today's repair.

**Red baseline reproduced:** isolated PG18, commit `f373e4effbae60e6f01acdb77de00f83312712d0`, test `scripts/agent3-refund-source-parity-pg18-qa.ts` failed intentionally with `'0' !== null`; this is a real read-side source bug, not a mock-only assertion.

**Fixed canonical source, no additional journal:** `src/branch/g16-finance-period.ts` commit `44db30e4a09e8a3f91f4a307c4d7a144229c24c7` now sums `g16_refund_payment_allocations` only where `a.recorded_at < b.at`, matching the existing original-refund event cutoff. `tests/g16-finance-period.test.ts` commit `1655f8e50d3a3e99da1f7a04464e61e913459c70` asserts both refund and allocation timestamps. Existing source, physical drawer, immutable original payment/refund rows and `cash_shifts` remain unchanged.

**Green exact-code evidence (`1655f8e5`):**
- Disposable `postgres:18-alpine` `127.0.0.1:55692/g16qa`, 87/87 registered original migrations + 110/110 UNNUMBERED QA-only candidate SQL loaded successfully; no SQL migration registration.
- Authenticated Fastify+real PostgreSQL `AGENT3_REFUND_SOURCE_PARITY_QA=YES G16_QA_PORT=55692 node --import tsx scripts/agent3-refund-source-parity-pg18-qa.ts`: **3 named outcomes PASS**: malformed original tracked refund causes UNKNOWN financial/due/P&L; retroactively repaired old refund remains UNKNOWN at historical opening while current closing is exact; repaired original source reports current verified parity with no fictional drawer movement. Wrong tenant remains denied.
- Finance unit tests **10/10 PASS**, TypeScript **PASS**, Web/API build **PASS** (existing Rollup large-chunk warning only).
- QA-only container `ozzyl-agent3-refund-cutoff-20261123` stopped and auto-removed. No production write, migration admission, main merge or deploy.

**CASH correction source-first finding (still OPEN):** The original cash drawer schema `sql/036_cashier_drawer_shifts.sql` recognizes only `CASH_SALE`, `CASH_COLLECTION`, `CASH_REFUND`, `CASH_PAID_OUT`, `CASH_TOPUP`; original `cash_drawer_verify_source()` and restricted writer check the corresponding evidence. In particular, an incorrect recorded cash collection **does not prove a physical cash payout**. Reusing `CASH_PAID_OUT` or `CASH_REFUND` to fake a correction is forbidden; a source-linked, authenticated, atomic original-journal **recording correction** with coherent shift/closed-shift reporting requires separate implementation and independent Finance/A00 review. No unsafe workaround or duplicate cash ledger was added.

**A00 action:** Review the tiny read-side as-of-cutoff change on this updated task branch, rerun scoped QA on exact integrated SHA, update canonical tracker, and keep full Agent 3 finance status PARTIAL / V1 HOLD until actual CASH/ACTIVE G10/supplier/WAC final posting is completed and independently certified.
