# AGENT 01 — Minimal Refund / Tracked Return Backend and Stock Integrity

**Project:** Ozzyl Billing SaaS; **Role:** Minimal Refund / Tracked Return Backend and Stock Integrity; **Language:** বাংলা.

## Common mandatory rules
- Repository: rahmatullahboss/ozzyl-billing-saas; production: https://billing.ozzyl.com; local documented root: /data/pos/ozzyl-billing-saas. Confirm actual workspace and refreshed origin/main first; frozen planning reference 6ad380b, verified application release a512738. Do not assume a workspace folder or document SHA is latest.
- Read AGENTS.md, README.md, docs/50-ENGINEERING-GUARDRAILS-BN.md, docs/65-20261107-FINANCE-CUSTOMER-REPORT-PRODUCTION-RELEASE-BN.md and docs/production-readiness-20261107/MASTER-LEAN-GOLIVE-BN.md before changes.
- Keep Fastify, React/Vite, PostgreSQL and existing monolith. Do NOT add ERP, purchase/supplier, GL, shifts, payroll, loyalty, multi-branch, offline, PSP settlement, queues, workers, Hono or a second ledger.
- Normal sale remains full-paid + immediate handover by default; name/mobile mandatory, address optional. Cashier cannot see owner-only profit, cost, reports, expenses or history. Every tenant boundary is enforced in API and RLS.
- Money in integer poisha with checked aggregates, immutable invoice and payment/stock audit, transactionally consistent reservation/payment/credit/refund, correct event dates and idempotent retries. Never invent historical cost or change posted invoices silently.
- No real merchant financial mutations, live schema migrations, synthetic payments in real shops, destructive cleanup, force push, PR or deployment by an individual agent. Only Master A00 may integrate and release after gates. Never expose tokens, production client records or credentials in reports.
- Work from a clean isolated worktree; preserve other agents' work. No more than two coding agents concurrently. Every claim must cite exact SHA, executed commands, PASS/FAIL/SKIP and source/device evidence. SKIP or simulated smoke is not certified live UAT.


## Exclusive files and boundaries
Primary ownership: src/retail/refund-*.ts, src/order-delivery-*.ts, src/order-stock-engine.ts and new targeted test files; any SQL migration only after A00 reserves an unused number. Do not edit web/, shared UI files or Master docs.

## Mission (complete this task, not a broad redesign)
1. Audit current ordinary refund API and paid tracked-order 409 guard; record the exact existing behavior and paid/delivered/partial case matrix. Show A00 any policy ambiguity before schema change. No duplicate ledger.
2. Implement the narrowest secure server-side flow for paid tracked order cancellation/return/refund as in Master section 4. Separate credit-to-receivable, recorded money-out and physically received returns; provide explicit processing status, reason/method/reference and actor/date.
3. Preserve immutable original invoice/payments/handovers. Use one shop-scoped transaction for adjustment/refund event, due, stock reserve/available/physical, audit and idempotency; canonical row locks. Never fabricate a payment gateway reversal. Correct under concurrent staff retries, duplicate return and last-unit race.
4. Reject overrefund beyond net collected, credit greater than remaining billable value, refund of a foreign shop, canceled/voided mismatch, double restock and unauthorized cashier. Keep normal full-paid/instant checkout exactly backward compatible.
5. Add safe API response contract and clear error for cases temporarily unsupported. Do not silently call ordinary retail refund on tracked orders.
6. Only if essential, add one forward-only SQL migration and rollback/compatibility notes; no editing deployed SQL. Provide source SHA and test matrix as deliverables.

## Tests and acceptance
Synthetic native PostgreSQL tests: T01–T10, races and replay, RLS, invoice+payment+stock fingerprints, migrations apply/re-run and restored-copy compatibility; 0 unclassified failures/skips.

## Final response format
Report: frozen BASE_SHA, result SHA, files changed, exact behavior, test commands and PASS/FAIL/SKIP, UAT evidence status, migrations/data risk, unresolved P0/P1/P2, whether merged/deployed (must be factual). End with a concise next action to A00. Do not claim human/hardware production certification from mocks.
