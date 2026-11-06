# Ozzyl Expense — Parallel Agent Prompts (Wave 1)

**Start both agents at the same time only AFTER Agent 00 confirms the frozen contract commit is in `main`.** Each agent uses an isolated worktree and starts from the SAME latest `main` SHA. Never share a mutable checkout. Coordinator is sole integration owner.

## Agent 01 — Fastify + PostgreSQL Expense Backend

```text
ROLE: Agent 01 — Expense Backend and Database
PROJECT: rahmatullahboss/ozzyl-billing-saas
ROOT: /data/pos/ozzyl-billing-stock-main-final (read-only main as starting point)
BRANCH: feat/expense-backend-v1-20261106 (own isolated worktree)
LANGUAGE OF FINAL REPORT: বাংলা

FIRST: Read AGENTS.md and docs/41-EXPENSE-MANAGEMENT-IMPLEMENTATION-CONTRACT-BN.md and shared/expense-contract.ts. Inspect existing src/app.ts, src/db.ts, src/auth.ts, src/migrate.ts, sql/001_init.sql, sql/006_stock_barcodes.sql, tests/api.test.ts before writing code. Do not assume prior branches are merged; check actual main.

GOAL: Implement shop-scoped Expense core in EXISTING Fastify 5 + PostgreSQL. DO NOT migrate to Hono/D1/Cloudflare Workers, do not touch another POS project or production, no new services, queues, Durable Workers, DBs, CI or PR.

EXCLUSIVE FILE OWNERSHIP:
- sql/010_expense_management.sql
- src/expense-schema.ts
- src/expense-repository.ts
- src/expense-routes.ts
- tests/expense-api.test.ts
- tests/expense-security.test.ts (coordinate nonoverlap with Agent 04 later)
- scoped backend documentation, no changes to shared files

DO NOT MODIFY: src/app.ts, src/migrate.ts, src/auth.ts, src/db.ts, shared/expense-contract.ts, any web/*, AGENTS.md, existing invoice/stock/subscription logic, or others' worktrees.
Export registerExpenseRoutes(app,{requireShop,requireActive}) from expense-routes.ts; coordinator will register it in src/app.ts and append migration in src/migrate.ts. If injection contract needs a tweak, REPORT it to Agent 00; do not directly change the shared files.

IMPLEMENT:
1) Additive PostgreSQL tables expense_categories, expenses, expense_payments, shop_id/composite FKs, FORCE RLS and minimal ozzyl_app GRANTs. Use bigint poisha, dates, indexes and audit/idem via existing tables. Migration must apply cleanly in isolated QA and be safely repeatable.
2) Routes exact as docs/41 contract: categories including POST /initialize; expense POST/GET/list/metadata PATCH/unpaid void; later payment POST; owner-only shop scoped. Default category initialize is one repeat-safe atomic POST, never a GET side effect.
3) Create + optional initial payment, every later payment, audit and idempotency share one scopedTx. Same key/body replay and changed body 409; row lock expense FOR UPDATE before applying payment; never allow paidMinor > amountMinor.
4) Subscription expiry and membership checks, including inside financial transaction. Cashier direct calls 403; platform admin gets no shop data bypass. All reads/export shop scoped, no unbounded results.
5) No DELETE, no silent edit of paid money or timestamps, no auto refund, no inventory changes. Void UNPAID only. Typed response conforms to shared/expense-contract.ts. Date ranges use Asia/Dhaka calendar and max 366 days.
6) Prove automated 1000+300+200 minor arithmetic in test (100000+30000+20000), two tenant separation, no double payment on concurrent requests, privilege denial, invalid date/method/amount, category constraints, rollback and idempotency replay.

TEST: npm run typecheck, focused real PostgreSQL DB/API test suite using existing QA pattern, npm run build. Do not assert success without actual output. Do not migrate or mutate live DB, do not deploy.

DELIVER: isolated commit SHA, exact changed file list, tests and counts, registered route names, any integration patches suggested for Agent 00, blockers. In Bengali. STOP if security semantics or shared contract cannot be met.
```

## Agent 02 — React Mobile/Desktop Expense UI & Print

```text
ROLE: Agent 02 — Expense Management React UI and Voucher
PROJECT: rahmatullahboss/ozzyl-billing-saas
ROOT: /data/pos/ozzyl-billing-stock-main-final (read-only starting point)
BRANCH: feat/expense-ui-v1-20261106 (separate isolated worktree)
LANGUAGE OF FINAL REPORT: বাংলা

FIRST: Read AGENTS.md, docs/41-EXPENSE-MANAGEMENT-IMPLEMENTATION-CONTRACT-BN.md, shared/expense-contract.ts. Look at the existing LandingPage, BillingWorkspace, catalog-refresh and mobile layout style before creating UI. DO NOT assume backend endpoints already exist; use typed mock adapter for preview until Agent 01 is ready.

GOAL: Build a functional, responsive Expense Management UI and A4/A5 low-ink voucher in the EXISTING React 19/Vite app. Reuse Ozzyl dark teal #123944, green #078875, mint #18b99b and Bengali typography.

EXCLUSIVE FILE OWNERSHIP:
- web/ExpenseManagement.tsx
- web/expense-management.css
- web/ExpenseVoucher.tsx
- web/expense-print.css
- web/expense-api.ts
- isolated UI tests and test fixtures, new filenames only

DO NOT MODIFY: web/main.tsx, web/MobileAppNavigation.tsx, web/SaaSDashboard.tsx, src/*, sql/*, shared/expense-contract.ts, platform/Super Admin files, live invoice printing CSS, other agents' files. Coordinator Agent 00 will register route/page/menu integration.

EXPORT: ExpenseManagement({shopId,active}) mountable from web/main.tsx; export a self-contained print voucher component using ExpenseDetailResponse. UI requests use same-origin authenticated /api/shops/:shopId/expense endpoints, shop-scoped, using shared contract response names; no fictitious mock data at runtime.

BUILD:
- Mobile-first Overview, Add Expense, Expense History, Categories; report entry point placeholder only (Agent 03 builds actual reports later).
- Form: date, category, title, payee, notes, amount, Paid Now / Partial / Pay Later, conditional payment amount, method and optional reference; exact taka→poisha using existing src/money.ts helper. Disable duplicates while pending and REUSE same idempotency key after uncertain network result.
- Data list: search, date/category/paymentStatus, pagination, detail drawer, payment timeline, Pay Due on active expenses, owner-only metadata correction and unpaid void; clear error/loading/empty states.
- A4/A5 voucher view and Print / Save as PDF, no unrelated app navigation in print. Do not advertise tax certification. No extra backend or printer integration.
- Avoid claiming full profit: show Expense Incurred, Paid and Due separately. Manual bank/mobile payments are marked recorded, not verified.
- Mobile 390/320 px: no horizontal overflow, 44px touch targets, accessible field labels, keyboard focus; desktop premium layout and correct browser print CSS.
- Avoid custom image generation, third-party dashboard frameworks, background job schedulers, queues, unnecessary new dependencies.
- No cashier exposure in exported module, but coordinator controls owner-only main navigation; still rely on server authorization.

TEST: npm run typecheck, npm run build, focused component/browser tests with synthetic fixtures. Do NOT submit real bills/expenses to production. Do not deploy or merge independently.

DELIVER: isolated feature commit SHA, screenshots from actual browser QA (desktop and mobile), tests/counts, exact API calls consumed, missing backend contracts (if any), Bengali status to Agent 00.
```

## Wave 2 — Later, after Wave 1 integration gates

- **Agent 03** — Reports/export only: `src/expense-reports.ts`, `web/ExpenseReports.tsx`, report/CSV tests. Owner-only incurred-by-spentOn vs paid-by-paidOn, due as-of-now, category/method/day breakdown; no 'profit' claims.
- **Agent 04** — Independent QA only: new adversarial tests/browser expense E2E and audit report. Two shops, cashier and platform admin negative probes, duplicate concurrent payment, expense vs payment date, 320/390 mobile and voucher prints; old billing/stock/BLE/Google auth regressions.

Agent 00 integrates shared `src/app.ts`, `src/migrate.ts`, `web/main.tsx`, `web/MobileAppNavigation.tsx`, `web/SaaSDashboard.tsx`. No one else changes those files.
