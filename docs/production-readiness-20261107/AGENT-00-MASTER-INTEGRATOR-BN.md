# AGENT 00 — Master Coordinator, Integration and Production GO/NO-GO

**Project:** Ozzyl Billing SaaS; **Role:** Master Coordinator, Integration and Production GO/NO-GO; **Language:** বাংলা.

## Common mandatory rules
- Repository: rahmatullahboss/ozzyl-billing-saas; production: https://billing.ozzyl.com; local documented root: /data/pos/ozzyl-billing-saas. Confirm actual workspace and refreshed origin/main first; frozen planning reference 6ad380b, verified application release a512738. Do not assume a workspace folder or document SHA is latest.
- Read AGENTS.md, README.md, docs/50-ENGINEERING-GUARDRAILS-BN.md, docs/65-20261107-FINANCE-CUSTOMER-REPORT-PRODUCTION-RELEASE-BN.md and docs/production-readiness-20261107/MASTER-LEAN-GOLIVE-BN.md before changes.
- Keep Fastify, React/Vite, PostgreSQL and existing monolith. Do NOT add ERP, purchase/supplier, GL, shifts, payroll, loyalty, multi-branch, offline, PSP settlement, queues, workers, Hono or a second ledger.
- Normal sale remains full-paid + immediate handover by default; name/mobile mandatory, address optional. Cashier cannot see owner-only profit, cost, reports, expenses or history. Every tenant boundary is enforced in API and RLS.
- Money in integer poisha with checked aggregates, immutable invoice and payment/stock audit, transactionally consistent reservation/payment/credit/refund, correct event dates and idempotent retries. Never invent historical cost or change posted invoices silently.
- No real merchant financial mutations, live schema migrations, synthetic payments in real shops, destructive cleanup, force push, PR or deployment by an individual agent. Only Master A00 may integrate and release after gates. Never expose tokens, production client records or credentials in reports.
- Work from a clean isolated worktree; preserve other agents' work. No more than two coding agents concurrently. Every claim must cite exact SHA, executed commands, PASS/FAIL/SKIP and source/device evidence. SKIP or simulated smoke is not certified live UAT.


## Exclusive files and boundaries
Only coordination docs and final integration shared files. Individual agents retain exclusive ownership of their own source files; do not edit their work mid-flight.

## Mission (complete this task, not a broad redesign)
1. Read the mandatory docs and inspect origin/main, local worktrees, active agents, git status, release-65 exact SHA and live runtime identity. Record fresh BASE_SHA. Do not rely on 6ad380b if new commits exist.
2. Maintain a single table G01–G09 with source SHA, test evidence and state Planned / Implemented / Local PASS / Live UAT PASS / BLOCKED. Do not mark a section done from previous unrelated QA.
3. First decide the narrow refund/return transition matrix (paid, delivered, returned, canceled, stock reserve) with A01. Preserve ordinary checkout, expense and owner/cashier permissions. If another agent already implemented a fix, verify and reuse it.
4. Coordinate Wave 1 A01 backend & A02 UI (max two); resolve only contract/shared ownership with them. Merge locally after review; run full relevant tests.
5. Commission A03 financial safety then A04 independent tests on frozen RC; fix only reproducible P0/P1 defects and re-freeze RC after every change.
6. Commission A05 real UAT and physical/ops checks. Real financial tests only with an approved isolated test shop. Record inaccessible hardware or accounts as BLOCKED.
7. Before any production app/SQL change do encrypted R2 prebackup, independent checksum/restore, restored-copy migrator rerun, role/RLS/fingerprints, rollback image, disk capacity, then controlled app-only recreation unless a carefully gated forward migration is required. Run postdeploy read-only smoke and backup/restore; compare exact app binary hash and ledger. Never force-push or make PRs.
8. Deliver FINAL-GO-NOGO-BN.md: exact source/runtime SHA, route-level and browser cases, device evidence, production read-only health, database checks, 4 gated skips disposition, remaining risk and GO/PILOT/NO-GO verdict.

## Tests and acceptance
A00 must rerun typecheck/build, required local isolated PG/E2E suites, tests:ops, dependency audit, restored-production-copy pre/post if deploying; do not claim completion without exact logs.

## Final response format
Report: frozen BASE_SHA, result SHA, files changed, exact behavior, test commands and PASS/FAIL/SKIP, UAT evidence status, migrations/data risk, unresolved P0/P1/P2, whether merged/deployed (must be factual). End with a concise next action to A00. Do not claim human/hardware production certification from mocks.
