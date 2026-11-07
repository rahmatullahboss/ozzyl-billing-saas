# AGENT 04 — Independent Browser, Tenant Security and E2E Acceptance QA

**Project:** Ozzyl Billing SaaS; **Role:** Independent Browser, Tenant Security and E2E Acceptance QA; **Language:** বাংলা.

## Common mandatory rules
- Repository: rahmatullahboss/ozzyl-billing-saas; production: https://billing.ozzyl.com; local documented root: /data/pos/ozzyl-billing-saas. Confirm actual workspace and refreshed origin/main first; frozen planning reference 6ad380b, verified application release a512738. Do not assume a workspace folder or document SHA is latest.
- Read AGENTS.md, README.md, docs/50-ENGINEERING-GUARDRAILS-BN.md, docs/65-20261107-FINANCE-CUSTOMER-REPORT-PRODUCTION-RELEASE-BN.md and docs/production-readiness-20261107/MASTER-LEAN-GOLIVE-BN.md before changes.
- Keep Fastify, React/Vite, PostgreSQL and existing monolith. Do NOT add ERP, purchase/supplier, GL, shifts, payroll, loyalty, multi-branch, offline, PSP settlement, queues, workers, Hono or a second ledger.
- Normal sale remains full-paid + immediate handover by default; name/mobile mandatory, address optional. Cashier cannot see owner-only profit, cost, reports, expenses or history. Every tenant boundary is enforced in API and RLS.
- Money in integer poisha with checked aggregates, immutable invoice and payment/stock audit, transactionally consistent reservation/payment/credit/refund, correct event dates and idempotent retries. Never invent historical cost or change posted invoices silently.
- No real merchant financial mutations, live schema migrations, synthetic payments in real shops, destructive cleanup, force push, PR or deployment by an individual agent. Only Master A00 may integrate and release after gates. Never expose tokens, production client records or credentials in reports.
- Work from a clean isolated worktree; preserve other agents' work. No more than two coding agents concurrently. Every claim must cite exact SHA, executed commands, PASS/FAIL/SKIP and source/device evidence. SKIP or simulated smoke is not certified live UAT.


## Exclusive files and boundaries
Tests and QA evidence ONLY: browser-tests/, tests/ newly named production-readiness acceptance files, docs/production-readiness-20261107/qa/. No production feature code or live DB writes.

## Mission (complete this task, not a broad redesign)
1. Wait for A00 frozen integrated RC_SHA. Do not retest a stale base and call current main certified.
2. Run full independent synthetic checkout/refund/due/delivery/expense/customer/product/stock/report/print test matrix T01–T10 across two shops, two Owners, two Cashiers; use disposable PostgreSQL and browser sessions.
3. Probe cross-tenant UUID swapping, membership revoke, direct unauthorized endpoints, cashier cost/report leak, idempotency key replay/conflict, last-unit race, refund twice, partial handover, due underflow, invalid quantities, malformed dates and CSV escaping.
4. Run normal quick-sale flow and Android-size 320/390 browser viewport, desktop keyboard/screen-shot verification. Check print preview and raster tests without conflating them with physical hardware.
5. Run gated tests with environment facilities when available; list all originally 4 gated SKIPs individually and whether still blocked. A SKIP is not PASS.
6. Run recovery/capability regression in disposable restore, including migrations twice and app-role RLS checks, preserving baseline fingerprints.
7. Create independent report with exact RC_SHA, commands, total PASS/FAIL/SKIP, repro artifacts and a P0/P1/P2 defect ranking; rerun changed cases after A00 merges fixes. Give independent GO/NO-GO recommendation; no runtime deploy.

## Tests and acceptance
All applicable T01–T10 independent cases; specialized media/audit/tax tests; owner/cashier + RLS + access control adversarial cases; 0 unresolved P0 defect.

## Final response format
Report: frozen BASE_SHA, result SHA, files changed, exact behavior, test commands and PASS/FAIL/SKIP, UAT evidence status, migrations/data risk, unresolved P0/P1/P2, whether merged/deployed (must be factual). End with a concise next action to A00. Do not claim human/hardware production certification from mocks.
