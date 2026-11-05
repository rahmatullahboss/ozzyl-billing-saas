# 15 — Concrete start-to-running plan for implementation agents
## Proposed file layout (not yet created as source code)
ozzyl-billing-saas/
  README.md
  AGENTS.md
  docs/
  apps/
    api/
      src/app.ts
      src/routes/auth.ts, shops.ts, bills.ts, reports.ts, platform.ts
      src/services/bill-post.ts, bill-void.ts, report-query.ts
      src/security/require-role.ts, require-shop.ts, require-plan.ts
    web/
      src/pages/Login.tsx, Signup.tsx, CashierBilling.tsx, CashierToday.tsx, OwnerReports.tsx, Staff.tsx, PlatformShops.tsx
      src/components/BillForm.tsx, Receipt.tsx
  packages/
    db/migrations/
    contracts/
  tests/
    unit/
    integration/
    e2e/
  infra/
    compose.dev.yml
  scripts/
    verify-local.sh
  .gitignore
NO apps/worker until needed, no inventory or product module files, no .github/workflows.

## Implementation steps
1. Initialize git main & GitHub private backup, safe .gitignore. Pin Node 26 LTS compatible runtime, Postgres 18 in development Docker image, package lock. Add exact local npm scripts; no network CI.
2. Build minimal Auth and Shop database tables with migrations. Seed shops A/B and cashier roles. Test cross-shop rules against non-owner RLS DB role.
3. Implement POST /bills (free-text + qty + unit price + paid amount), transactional idempotency, receipt read. Build simple cashier page. Verify 2x15+1x20=50 and repeated submit yields 1 bill.
4. Implement owner-only void and reports; cashier own-today API. Direct endpoint tests (not just visual hidden UI).
5. Add self-signup/shop provisioning, invite staff, manual subscription plan/expiry and superadmin list.
6. Browser receipt CSS 58/80mm and A4 + Bangla test on real hardware. Print does not mutate data.
7. Local typecheck/lint/unit/integration/e2e/security; stress idempotency, independently restore backup; gather report with SHA.
8. Conduct real shop pilot only after explicit permission, production secrets/host/legal/backup sign-off.

## Database future-proofing *without* extra complexity
invoice_lines stores free-text description, quantity, unit price, total permanently. Future nullable product_id can be added without touching old lines. No inventory-specific migrations today.

## Exact local scripts contract (when code exists)
npm run lint / typecheck / test:unit / test:db / test:e2e / test:security / build / verify:local.
Acceptance: verify:local exits nonzero on any failure and prints test environment, SHA and outcomes; no suppressed failures, no fake green badges.

## First engineer's prompt
Read README.md and AGENTS.md; implement ONLY first end-to-end fully-paid free-text bill from localhost to PostgreSQL 18, including owner+cashier login scope, exact arithmetic, idem and print view, without inventory, GitHub Actions, or outside source modification. Run local tests and report actual outputs. Stop when slice is stable and demoable, before adding dashboards.
