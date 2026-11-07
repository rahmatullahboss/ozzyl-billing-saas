# AGENT 02 — Compact Refund UI and Everyday Billing Usability

**Project:** Ozzyl Billing SaaS; **Role:** Compact Refund UI and Everyday Billing Usability; **Language:** বাংলা.

## Common mandatory rules
- Repository: rahmatullahboss/ozzyl-billing-saas; production: https://billing.ozzyl.com; local documented root: /data/pos/ozzyl-billing-saas. Confirm actual workspace and refreshed origin/main first; frozen planning reference 6ad380b, verified application release a512738. Do not assume a workspace folder or document SHA is latest.
- Read AGENTS.md, README.md, docs/50-ENGINEERING-GUARDRAILS-BN.md, docs/65-20261107-FINANCE-CUSTOMER-REPORT-PRODUCTION-RELEASE-BN.md and docs/production-readiness-20261107/MASTER-LEAN-GOLIVE-BN.md before changes.
- Keep Fastify, React/Vite, PostgreSQL and existing monolith. Do NOT add ERP, purchase/supplier, GL, shifts, payroll, loyalty, multi-branch, offline, PSP settlement, queues, workers, Hono or a second ledger.
- Normal sale remains full-paid + immediate handover by default; name/mobile mandatory, address optional. Cashier cannot see owner-only profit, cost, reports, expenses or history. Every tenant boundary is enforced in API and RLS.
- Money in integer poisha with checked aggregates, immutable invoice and payment/stock audit, transactionally consistent reservation/payment/credit/refund, correct event dates and idempotent retries. Never invent historical cost or change posted invoices silently.
- No real merchant financial mutations, live schema migrations, synthetic payments in real shops, destructive cleanup, force push, PR or deployment by an individual agent. Only Master A00 may integrate and release after gates. Never expose tokens, production client records or credentials in reports.
- Work from a clean isolated worktree; preserve other agents' work. No more than two coding agents concurrently. Every claim must cite exact SHA, executed commands, PASS/FAIL/SKIP and source/device evidence. SKIP or simulated smoke is not certified live UAT.


## Exclusive files and boundaries
Exclusive: web/retail/RefundDialog.tsx, web/TrackedOrders.tsx, web/order-delivery-api.ts, associated CSS and focused browser fixtures; do not edit backend/SQL or ownership-shared files without A00 delegation.

## Mission (complete this task, not a broad redesign)
1. Inspect current actual Owner/Staff normal quick-bill, Customer Picker, Due, Delivery, Refund and print workflows. Do not reinvent Customer or Product modules.
2. Work with A01 agreed API shape to present one compact Refund / Return action from invoice or tracked order. Clear amount actually received, refundable max, credit/due adjustment, physical return qty, restock yes/no, reason, method/reference and current status. No extra approval layer or new dashboard.
3. Default path remains product/customer -> fully paid -> immediately delivered -> print, with advanced credit/delivery behind optional path; no extra required modal for normal sale.
4. Show readable Bengali labels, validation, confirmation of financial/stock impact, successful receipt/reference and actionable error state; disable unsafe unsupported cases instead of hiding errors. Prevent accidental duplicate submits; rely on backend idempotency.
5. Verify Owner vs Cashier rights; no sensitive owner-only cost/report leaked into UI/API. Mobile 320/390px, keyboard, accessible focus, barcode/product search, fast print layout.
6. Deliver screenshots/video evidence with synthetic data and measurable user clicks/scroll from sale to receipt; no marketing/visual redesign or expansion of modules.

## Tests and acceptance
Chrome E2E for full-pay 1-path, due/part-delivery, refund, reprint, 320/390px, keyboard, owner/cashier, double-click, failure retry; build/typecheck PASS.

## Final response format
Report: frozen BASE_SHA, result SHA, files changed, exact behavior, test commands and PASS/FAIL/SKIP, UAT evidence status, migrations/data risk, unresolved P0/P1/P2, whether merged/deployed (must be factual). End with a concise next action to A00. Do not claim human/hardware production certification from mocks.
