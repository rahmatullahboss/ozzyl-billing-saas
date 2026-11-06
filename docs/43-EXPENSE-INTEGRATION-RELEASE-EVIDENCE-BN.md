# Expense V1 — Master Agent 00 Integration / Independent QA Evidence (2026-11-06)

## Technical scope

Implemented within the existing Ozzyl Billing SaaS Fastify 5 / React 19 / PostgreSQL 18 project. Agent 01 backend at `c99fec9` and Agent 02 UI at `45a7fd3` merged to an isolated integration branch and wired by Master Agent 00.

- Register `registerExpenseRoutes(app,{requireShop,requireActive})` before Fastify static routes in `src/app.ts`.
- Append additive `010_expense_management.sql` to `src/migrate.ts`. Do not drop or reset existing tables.
- Owner-only `খরচ ব্যবস্থাপনা` navigation on desktop and mobile; Owner Dashboard quick action.
- `ExpenseManagement` mounts only for current Owner shop. Cashier sees no module. Backend independently checks every Expense route.
- Category API response typing aligned to backend `{category:ExpenseCategoryDto}`; note search aligns to UI placeholder. First-run empty-category setup shortcut added.
- Existing report and CSV endpoints from Agent 01 reused—NO duplicate Agent 03 routes.
- Expense vouchers A4/A5; no artificial profit calculation. Financial writes use integer poisha, idempotency, row locks and audit.
- Expanded local QA schema preflight: 8 forced RLS tables and Expense append-only DELETE restrictions.
- Expanded local PostgreSQL restore: 36 source/restored metrics including Expense categories, amount, paid, payment, hashed state and paid/payment equality; 10 table forced RLS check.
- Updated encrypted offsite restore verifier to accept existing 6-table pre-migration schema and require 9-table RLS post-migration, plus Expense paid/payment consistency.

## Verified isolated QA results

- `npm run qa:prepare`: PASS including 010 idempotent migration and permissions.
- `npm test`: **26/26 PASS** (including Expense PostgreSQL concurrency/tenant/RLS, special search and payments).
- `npm run test:ops`: **3/3 PASS**.
- `npm run build`: PASS, TypeScript, React Vite, Fastify bundled app.
- `npx playwright test browser-tests/expense-ui.spec.ts --config=browser-tests/expense-playwright.config.ts`: **6/6 PASS** (synthetic visual fixtures).
- `npx playwright test browser-tests/expense-live-integration.spec.ts`: **1/1 PASS** (real signup, email verification, Owner navigation, default category init, ৳1000 expense with ৳300 initial payment + ৳200 second payment, actual report ৳500 due, CSV, A5 voucher, 390px mobile).
- **All 22 existing Chrome browser regression tests** independently passed in small batches (billing, barcode, Bluetooth, catalog, Google auth, identity, invoice, landing, password eye, platform, social preview, stock labels, subscription).
- `npm run restore:qa`: **36/36 metrics PASS**, including shop financial amount/payout hashes and new expenses; `expenseBalanceIntegrity=t`.
- `npm audit --omit=dev --audit-level=high`: **0 vulnerabilities**.

The single all-in-one `npm run test:e2e` attempt hit the execution time cap, therefore the full suite was run in smaller verified batches. This is an execution-limit constraint, **not a test assertion failure**.

## Production safety

Before production **schema migration**:
1. Check branch `main` has no concurrent unreviewed changes.
2. Encrypted R2 upload, remote SHA-256 download match, and isolated PostgreSQL restore must all PASS. Preserve previous Docker app image for rollback.
3. Build Docker image from merged `main`. Migrate only after backup. Validate new tables are present, forced RLS and least-privilege app role, preexisting invoice counts unchanged.
4. Restart only app container, verify readiness, public HTML asset and authenticated expense endpoints; avoid creating sample expenses in real customer shops.
5. Take a follow-up R2 backup after migration to certify new tables in restored dump.
6. If any verification fails, stop, keep old app image, and disclose precise blocker. Additive schema cannot simply be rolled back by deleting tables once real expenses exist.

**Scope note:** Real operator usability on a live customer device was not attested; browser and local PostgreSQL QA are synthetic.
