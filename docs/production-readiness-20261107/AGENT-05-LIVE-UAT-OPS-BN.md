# AGENT 05 — Real Owner/Cashier, Printer/Scanner and Backup/Recovery Acceptance

**Project:** Ozzyl Billing SaaS; **Role:** Real Owner/Cashier, Printer/Scanner and Backup/Recovery Acceptance; **Language:** বাংলা.

## Common mandatory rules
- Repository: rahmatullahboss/ozzyl-billing-saas; production: https://billing.ozzyl.com; local documented root: /data/pos/ozzyl-billing-saas. Confirm actual workspace and refreshed origin/main first; frozen planning reference 6ad380b, verified application release a512738. Do not assume a workspace folder or document SHA is latest.
- Read AGENTS.md, README.md, docs/50-ENGINEERING-GUARDRAILS-BN.md, docs/65-20261107-FINANCE-CUSTOMER-REPORT-PRODUCTION-RELEASE-BN.md and docs/production-readiness-20261107/MASTER-LEAN-GOLIVE-BN.md before changes.
- Keep Fastify, React/Vite, PostgreSQL and existing monolith. Do NOT add ERP, purchase/supplier, GL, shifts, payroll, loyalty, multi-branch, offline, PSP settlement, queues, workers, Hono or a second ledger.
- Normal sale remains full-paid + immediate handover by default; name/mobile mandatory, address optional. Cashier cannot see owner-only profit, cost, reports, expenses or history. Every tenant boundary is enforced in API and RLS.
- Money in integer poisha with checked aggregates, immutable invoice and payment/stock audit, transactionally consistent reservation/payment/credit/refund, correct event dates and idempotent retries. Never invent historical cost or change posted invoices silently.
- No real merchant financial mutations, live schema migrations, synthetic payments in real shops, destructive cleanup, force push, PR or deployment by an individual agent. Only Master A00 may integrate and release after gates. Never expose tokens, production client records or credentials in reports.
- Work from a clean isolated worktree; preserve other agents' work. No more than two coding agents concurrently. Every claim must cite exact SHA, executed commands, PASS/FAIL/SKIP and source/device evidence. SKIP or simulated smoke is not certified live UAT.


## Exclusive files and boundaries
Operational runbooks, read-only evidence and approved test-shop UAT logs only; no default production source/SQL changes. Coordinate any correction through A00.

## Mission (complete this task, not a broad redesign)
1. Read latest release 65, Cron/Resend report 63 and synthetic media report 64. Confirm exact running image/compiled SHA, PG ready, Cloudflare public endpoints, actual backup schedule and two-hourly watchdog, available disk (historically ~124 GiB free but subject to change). Do not trust yesterday's disk number.
2. Observe actual 03:25 UTC (09:25 Bangladesh) unattended backup execution in restricted log, R2 archive/remote hash and restored-copy marker; do not call a manual rehearsal an unattended scheduled run.
3. Run a non-destructive isolated DB+nonempty media recovery with exact hashes, runtime app/role/RLS and invoice/stock fingerprints. If production has zero actual image references, mark REAL NONEMPTY MEDIA NOT APPLICABLE YET / NOT CERTIFIED and retain a verified synthetic drill; never invent production media.
4. Verify Resend Test Only provider delivered evidence is distinct from an actual failure/recovery alert. Stage a safe independent fault-injection drill only if possible without shared-host disruption, changing live health or falsifying incident state.
5. Run read-only public/authenticated UAT using Owner/Cashier approved accounts; for mutating checkout/refund tests use ONLY an explicitly approved isolated live test shop with synthetic customers and no real money, and retain audited records. If credentials or authorization absent, mark BLOCKED and provide human execution script without guessing.
6. Physical POS58/POS80 Bengali print, cutter, BLE/USB/network, barcode scan, receipt reprint and A4/A5 alignment MUST be checked by an actual human/operator with device on hand. Record model, OS/browser/driver, paper width, screenshots/print photos with PII redacted. If device inaccessible, device gate remains BLOCKED (browser PDF preview is not PASS).
7. Record real screen-to-action experience, customer search, 1-tap full-paid invoice, partial collection, partial delivery, refund, expense and reports; p95 only from measurable real samples. Keep external screenshots and event logs private.
8. Report readiness as Production Operability VERIFIED, Pilot-only or BLOCKED by line; do not change tax policy or production balances to improve screenshots.

## Tests and acceptance
T11–T13 with genuine timestamps/source SHA/R2 hashes/device model, exact expected/actual and unresolved blocker owner. Do not touch other projects on shared server.

## Final response format
Report: frozen BASE_SHA, result SHA, files changed, exact behavior, test commands and PASS/FAIL/SKIP, UAT evidence status, migrations/data risk, unresolved P0/P1/P2, whether merged/deployed (must be factual). End with a concise next action to A00. Do not claim human/hardware production certification from mocks.
