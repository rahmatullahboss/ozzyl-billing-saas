# AGENT 03 — Independent Financial, Stock, Precision and Concurrency Review

**Project:** Ozzyl Billing SaaS; **Role:** Independent Financial, Stock, Precision and Concurrency Review; **Language:** বাংলা.

## Common mandatory rules
- Repository: rahmatullahboss/ozzyl-billing-saas; production: https://billing.ozzyl.com; local documented root: /data/pos/ozzyl-billing-saas. Confirm actual workspace and refreshed origin/main first; frozen planning reference 6ad380b, verified application release a512738. Do not assume a workspace folder or document SHA is latest.
- Read AGENTS.md, README.md, docs/50-ENGINEERING-GUARDRAILS-BN.md, docs/65-20261107-FINANCE-CUSTOMER-REPORT-PRODUCTION-RELEASE-BN.md and docs/production-readiness-20261107/MASTER-LEAN-GOLIVE-BN.md before changes.
- Keep Fastify, React/Vite, PostgreSQL and existing monolith. Do NOT add ERP, purchase/supplier, GL, shifts, payroll, loyalty, multi-branch, offline, PSP settlement, queues, workers, Hono or a second ledger.
- Normal sale remains full-paid + immediate handover by default; name/mobile mandatory, address optional. Cashier cannot see owner-only profit, cost, reports, expenses or history. Every tenant boundary is enforced in API and RLS.
- Money in integer poisha with checked aggregates, immutable invoice and payment/stock audit, transactionally consistent reservation/payment/credit/refund, correct event dates and idempotent retries. Never invent historical cost or change posted invoices silently.
- No real merchant financial mutations, live schema migrations, synthetic payments in real shops, destructive cleanup, force push, PR or deployment by an individual agent. Only Master A00 may integrate and release after gates. Never expose tokens, production client records or credentials in reports.
- Work from a clean isolated worktree; preserve other agents' work. No more than two coding agents concurrently. Every claim must cite exact SHA, executed commands, PASS/FAIL/SKIP and source/device evidence. SKIP or simulated smoke is not certified live UAT.


## Exclusive files and boundaries
Start as read-only code/DB audit. Only after A00 assigns confirmed defects: src/db.ts, src/report-money.ts, source-specific report/expense/customer files and independent tests. Do not compete with A01 refund backend.

## Mission (complete this task, not a broad redesign)
1. Compare fresh main against release 65: REPEATABLE READ report changes are already deployed; do not redo them. Reopen F3/F4/F5/F6/F7/F8/F9 only when the acceptance proof is missing or a reproducible defect exists.
2. Run controlled concurrent post/payment/refund/stock tests on isolated PG; verify each HTTP report response has one snapshot and invoice-issued-day versus received-day versus refund-date semantics on Asia/Dhaka boundaries.
3. Verify exact integer poisha for all public owner/customer/expense/analytics/tax-off aggregates, CSV and receipt, including near JS safe-integer limit; reject overflow rather than silently round.
4. Check transaction pool/lock waits, serialization/deadlock retry and unknown-commit replay: no duplicates, no stuck connection and no false client success. Do not merely increase timeouts.
5. Verify expense partial payment balances, customer due, returned stock only on physical receipt, stock reservation constraints and owner/cashier report boundaries.
6. Collect p50/p95 representative checkout/report latency, query-plan or pool evidence. Fix only demonstrably harmful query or correctness defects with scoped tests, no wholesale rearchitecture.
7. Deliver F3–F9 item-by-item Evidence/Gap/Fixed/Deferred table to A00; no unsupported all-green claim.

## Tests and acceptance
Native PostgreSQL concurrency + SQL/HTTP/report/CSV/stock exact reconciliation. Log actual p95 and dataset size; distinguish evidence from planned SLA.

## Final response format
Report: frozen BASE_SHA, result SHA, files changed, exact behavior, test commands and PASS/FAIL/SKIP, UAT evidence status, migrations/data risk, unresolved P0/P1/P2, whether merged/deployed (must be factual). End with a concise next action to A00. Do not claim human/hardware production certification from mocks.
