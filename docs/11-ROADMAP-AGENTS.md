# 11 — Extremely short build roadmap + precise agent scopes
**North star:** first working bill, then secured staff reporting. Do NOT implement inventory.

## M0 — Local foundation
Initialize independent Git repo, safe .gitignore, Node LTS lockfile, Vite React shell, Fastify API skeleton, PostgreSQL migrations, synthetic demo shops. Locally test scripts only. No GitHub Actions.

## M1 — First real bill (critical vertical slice)
Owner login, one tenant, cashier login, one screen free-text lines and amount, POST /bills with server calculation/transaction/idempotency, receipt view and print. No dashboard beyond navigation. On M1 demo ensure 2×15 + 1×20=50 and reprint doesn't create a second bill.

## M2 — Permission + owner accounts
Owner report today/date-range/by-employee and CSV; cashier own-today only; any other report 403/404; two-shop separation test; owner void with audit; harden login and staff disable; print on target thermal printer.

## M3 — Small SaaS onboarding
Self-registration + email verification, shop + owner, cashier invitation, trial/expiry, platform admin shop list/renewal (manual and audited). No payment gateway. Backend subscription block on new bills.

## M4 — Independent QA + pilot readiness
Run all local tests, 20-bill scenarios, fault injection, independent encrypted backup restore, load baseline, security audit; real merchant test and applicable NBR receipt review before any public launch.

## Proposed agents — maximum 2 concurrent coding agents
Agent 00: architecture coordinator, contract freeze, integrate local main, gate proofs; not allowed to claim release by checking docs.
Agent 01: UI + printing + Bangla localization; owns apps/web and print CSS only.
Agent 02: identity, tenant isolation, membership, RBAC; owns auth & tenancy modules/migrations.
Agent 03: billing command/DB transaction, immutable lines, receipts, owner void; owns billing backend.
Agent 04: owner reports/role-scoped queries/CSV; owns report endpoints and UI contract coordination.
Agent 05: SaaS plans/trial/platform admin; owns control-plane.
Agent 06: independent tester/backup/security/ops; owns tests/QA scripts/runbooks, doesn't rewrite billing behind reviewer's back.

### Recommended order
00→02→03 (coordinate schema) → 01 in parallel after contract → 04 → 05 → 06 gates. Integrate each coherent slice in local main; do not leave 10 PRs. Do not let modules outrun full billing E2E.

### Common agent prompt (copy and customize)
You are [agent ID] in /data/pos/ozzyl-billing-saas. Read README.md, AGENTS.md, relevant docs. V1 is billing-only with NO inventory/catalog/purchase/stock. Do not touch sibling NexoPOS worktrees.
Task: [specific bounded files and testable behavior]. Start from latest local main, use local isolated branch/worktree, keep shared files coordinated. No PR and no GitHub Actions/CI.
Implement exact tests locally: [repro commands], PostgreSQL real DB tests where relevant. Validate cashier cannot read owner reports/historical data, tenant isolation, idempotency, exact amount and subscription gating.
Independently review; merge non-force into local main only after passing; retest main; push main to private GitHub mirror if authorized. No production deploy without explicit permission.
Provide Bengali evidence: files, tests pass/fail counts, current SHA, what is blocked. Never invent pass/deploy.

## Stop-the-line
No verified receipt after first complete vertical slice? Freeze new features, diagnose, compare with old POS; don't continue with marketplace, inventory or extra dashboards. Avoid feature creep disguised as infrastructure.
