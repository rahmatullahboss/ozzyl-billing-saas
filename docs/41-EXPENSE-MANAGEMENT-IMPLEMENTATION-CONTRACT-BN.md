# Agent 00 — Ozzyl Billing Expense Management: Frozen V1 Implementation Contract

**তারিখ:** ২০২৬-১১-০৬  
**Project:** `rahmatullahboss/ozzyl-billing-saas` / `billing.ozzyl.com`  
**Baseline inspected:** `main` at `fd365db` (includes Google GIS, subscription center, social preview and prior POS changes).  
**Stack:** Fastify 5, PostgreSQL, React 19 + Vite + TypeScript, Docker/Cloudflare Tunnel. **No Hono, D1 or migration to another framework.**

## 1. Product / financial decisions — FROZEN

This is a **lightweight shop-scoped Expense Management module**, not General Ledger or a second Expense Tracker application. Keep all existing invoices, invoice payments, stock, barcode, SaaS subscription and platform-admin operations unchanged.

- **Only Owner** can create, list, pay, manage categories, void unpaid expenses, print vouchers, view/export expense reports. Cashier cannot see module and all direct cashier API calls fail 403. A platform admin is not a merchant owner by default.
- A shop expense has one **incurred amount** `amountMinor` and zero or more **payments actually recorded**. `paidMinor` is transactionally consistent with payment rows; `dueMinor=amountMinor-paidMinor`. `UNPAID/PARTIAL/PAID` is derived, not independently writable.
- `spentOn` = incurrence date; `paidOn` = money recorded as paid. Both are ISO `YYYY-MM-DD` (business calendar Asia/Dhaka); UTC `createdAt` remains a real timestamp. Reports must never mix date bases.
- Money is **integer poisha** (BDT minor units); validate positive safe integers, reject negatives/zero/NaN/Infinity/fractions, cap amounts before database writes, never do monetary calculations using floating point.
- Payment methods are exactly `CASH`, `MANUAL_MOBILE`, `MANUAL_BANK` (manual records do not verify bank or bKash settlement).
- **No automatic profit claim.** Sales/collections, Expense Incurred, Expense Paid and Expense Due are separate. Stock-in does not create a supplier payable or COGS. A manually entered 'Inventory Purchase' expense does **not** automatically change inventory or stock costing.
- **No full GL, bank reconciliation, salary engine, cheque workflow, Durable Object, extra scheduler, attachment storage, or configurable multi-approver engine in V1.** Recurring and budgets in V2.
- Existing Expense Tracker at `/home/user/Desktop/expense-tracker` provides reference behavior only; **do not edit/reuse its D1 database or copy Hono schema verbatim**.

## 2. Frozen shared types

`shared/expense-contract.ts` is owned by **Agent 00**. Agent 01 and Agent 02 import its types but never independently change them. No backend code is deployed yet by this contract commit.

### Current V1 input semantics

`CreateExpenseInput`:
```json
{
  "categoryId": "6b81857a-7557-4cd1-8c7b-2cd6b405d0e5",
  "title": "দোকানের ভাড়া",
  "paidTo": "বাড়িওয়ালা",
  "note": "নভেম্বর",
  "amountMinor": 100000,
  "spentOn": "2026-11-06",
  "initialPayment": {
    "amountMinor": 30000,
    "method": "CASH",
    "paidOn": "2026-11-06",
    "reference": null
  }
}
```
- `initialPayment: null` or omitted => unpaid. `initialPayment.amountMinor === amountMinor` => paid. Between 1 and amount-1 => partial.
- Subsequent `POST /payments` accepts `ExpenseInitialPaymentInput`.
- Metadata-only correction may edit `categoryId, title, paidTo, note` with an explicit reason; **must not** alter monetary amount, original `spentOn`, prior payments or their dates.
- Unpaid void requires a reason, is reversible only by a separately designed recovery action (not in V1), never uses DELETE. **Paid or partial expenses cannot be voided/cancelled in V1**, avoiding a false cash refund; an audited financial reversal/credit will be a separate later feature.

## 3. Frozen Fastify routes

Prefix all routes with `/api/shops/:shopId`; `shopId` from server-authenticated membership, not a trusted client header.

| Method | Path suffix | Action | Permission |
|---|---|---|---|
| GET | `/expense-categories` | List active + archived categories | Owner |
| POST | `/expense-categories/initialize` | Idempotently seed shop-specific default categories once | Owner + active subscription |
| POST | `/expense-categories` | Add custom category | Owner + active subscription |
| PATCH | `/expense-categories/:categoryId` | Rename / archive; category in use remains referentially valid | Owner + active subscription |
| GET | `/expenses` | Page and filters `from,to,q,categoryId,paymentStatus,status,page,limit` | Owner |
| POST | `/expenses` | Create expense + optional initial payment, one SQL transaction | Owner + active subscription |
| GET | `/expenses/:expenseId` | Expense, payments, audit | Owner |
| PATCH | `/expenses/:expenseId` | Only metadata correction + reason | Owner + active subscription |
| POST | `/expenses/:expenseId/payments` | Pay partial / settle due, with row lock | Owner + active subscription |
| POST | `/expenses/:expenseId/void` | Void **unpaid only**, reason + audit | Owner + active subscription |
| GET | `/expense-reports?from=YYYY-MM-DD&to=YYYY-MM-DD` | Date-correct totals + breakdown | Owner |
| GET | `/expense-reports/export.csv?from=...&to=...` | Owner CSV with spreadsheet injection protection | Owner |

- Detail response: `ExpenseDetailResponse {expense,payments,audit}`.
- Create/payment response: same detail with optional `replayed`.
- List response: `ExpenseListResponse {items,page,limit,total,hasNext}`. Default limit 25, maximum 100, stable order `spent_on DESC, created_at DESC,id DESC`.
- Category GET response: `{categories:ExpenseCategoryDto[]}`.
- Report response: `ExpenseReportResponse` from the shared contract.
- No unbounded list. Trim/validate query and text. `q` max 100 characters; title 1–160, payee 0–160, note 0–500; category 1–80; reason 8–300. Date ranges maximum 366 days, valid calendar dates, inclusive `from/to`. Store dates in DATE not timestamp strings.
- `Idempotency-Key` mandatory for **each financial write** and category mutations; exact project format `[A-Za-z0-9_-]{16,100}`. Same shop/action/key + body hash => replay, changed body => 409. Reusing keys for new actions is not allowed to create duplicate expenses/payments.
- Error shapes follow existing `src/app.ts` handler: 401 unauthenticated, 403 not owner or inactive subscription, 404 unknown/non-visible record, 409 duplicate/conflict, 422 validation. Test real response shapes.
- Read routes follow existing entitlement/read policy; expired shop may view legitimate expense history/export; financial writes are blocked.

## 4. PostgreSQL migration and concurrency

Create **additive** `sql/010_expense_management.sql` (Agent 01) after existing `009_google_identity.sql`.

Tables:
1. `expense_categories`: UUID id, `shop_id`, name, active flag, created_by, timestamps, composite unique (shop_id,id), unique lower/trim name per shop. No hard delete.
2. `expenses`: UUID id, `shop_id`, `category_id`, title, paid_to, note, `amount_minor BIGINT >0`, `paid_minor BIGINT >=0` with `paid_minor<=amount_minor`, `spent_on DATE`, status `ACTIVE/VOIDED`, created_by, timestamps, optional void actor/reason, composite FK `(shop_id,category_id)`.
3. `expense_payments`: UUID id, `shop_id`, `expense_id`, `amount_minor BIGINT>0`, method, reference, `paid_on DATE`, recorded_by, created_at, composite FK `(shop_id,expense_id)`. Append only.
4. Existing `idempotency_keys` and `audit_events` are reused. No general ledger or new event bus.

Security:
- Every new shop table: `ENABLE ROW LEVEL SECURITY` **and** `FORCE ROW LEVEL SECURITY`; `USING` and `WITH CHECK` tied to transaction-local `app.shop_id`.
- The `ozzyl_app` role receives explicit minimal `SELECT/INSERT` plus narrowly granted safe updates only; no DELETE on expense/expense payment/audit rows. Composite foreign keys prevent cross-shop references.
- `scopedTx(shopId,...)` + OWNER check and subscription before mutation; re-verify inside transaction at sensitive financial writes to avoid disable/expiry races.
- On later payment: lock `expenses` row `FOR UPDATE`; validate active status and `amountMinor <= dueMinor`, insert payment, atomically increment paid, append audit, update idempotency snapshot, commit.
- Seed default categories through `POST /expense-categories/initialize` with `INSERT ... ON CONFLICT DO NOTHING`, safely callable once on opening the module. Do not mutate database inside GET just to seed categories.
- Database index examples: `(shop_id,spent_on DESC,id DESC)`, `(shop_id,category_id,spent_on DESC)`, `(shop_id,expense_id,paid_on DESC)`.
- No destructive migration of existing tables, shop records, invoice amounts or stock balances. Test applying migration twice in isolated PostgreSQL.

## 5. Reporting semantics (Agent 03)

For selected date range `from` through `to` inclusive:
- `incurredMinor`: sum ACTIVE expense amounts where **spent_on** inside range.
- `paidMinor`: sum payment events where **paid_on** inside range; payments for old expenses count if paid now.
- `outstandingOnPeriodExpensesMinor`: sum current remaining due **for expenses incurred in range**, *as of report generation*, not a historical as-of balance.
- `outstandingAllTimeMinor`: all shop active expenses' remaining due *as of now*, no period filter.
- Category breakdown groups incurred amount; payment method groups paid amount; daily series carries distinct incurred/paid per date.
- Voucher prints the authoritative expense + payments, A4/A5 only, low-ink and print-only CSS. An expense voucher is never an NBR VAT invoice.
- Sales may appear as a separate existing owner-only figure, but **do not subtract expenses and label profit**. No reconcilable cash/bank balance exists yet.

## 6. Agent file ownership — hard boundaries

Agent 00 owns all shared integration: `src/app.ts`, `src/migrate.ts`, `web/main.tsx`, `web/MobileAppNavigation.tsx`, `web/SaaSDashboard.tsx`, `shared/expense-contract.ts`, `AGENTS.md`, and integration/release scripts.

**Wave 1 — exactly two concurrent coding agents after this contract commit:**
- **Agent 01 Backend:** `sql/010_expense_management.sql`, `src/expense-routes.ts`, `src/expense-repository.ts`, `src/expense-schema.ts`, `tests/expense-api.test.ts`, `tests/expense-security.test.ts`. Export `registerExpenseRoutes(app,{requireShop,requireActive})` with project-compatible auth helpers injected by Agent 00. Do NOT edit `src/app.ts` or `src/migrate.ts`. No frontend edits.
- **Agent 02 Frontend:** `web/ExpenseManagement.tsx`, `web/expense-management.css`, `web/ExpenseVoucher.tsx`, `web/expense-print.css`, `web/expense-api.ts` and focused UI tests. Export `ExpenseManagement({shopId,active})` that is mountable by Agent 00. Do NOT edit `web/main.tsx` or `web/MobileAppNavigation.tsx`. No backend edits. Use the shared contract and mock fixture data until API is ready.

**Wave 2:** after Agent 01/02 merge-ready, Agent 03 reports/export (`src/expense-reports.ts`, `web/ExpenseReports.tsx`, tests) and Agent 04 independent adversarial QA (`tests/expense-adversarial*.test.ts`, `browser-tests/expense-*.spec.ts`, QA report) may run in parallel. Agent 00 remains sole integrator.

Agent 00 alone:
1. Inspect all worktrees, validate each branch/commit/changed paths and test outputs. Do not overwrite other agents' uncommitted work.
2. Register new routes in the existing Fastify app and append migration to `src/migrate.ts`; mount Expense page into desktop and mobile Owner-only nav and dashboard.
3. Re-run `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run restore:qa`, production build and independent adversarial tenant tests. Compare original billing/stock/report totals before/after integration.
4. Merge passing branches without force; no PR or GitHub Actions. Review remote main changes before push.
5. Only after all gates pass: encrypted R2 production backup, download/checksum and clean restore verification, additive migration on live database, Docker app build/restart, local and public smoke checks, explicit rollback strategy. No release if any gate fails.
6. Report exact SHA, migration/schema state, tests, screenshot evidence, successful deployment, and unresolved issues **in Bengali**.

## 7. Acceptance examples (must be automated)

- Owner records **৳1,000** expense with **৳300** paid initially, later **৳200**: incurred ৳1,000, paid ৳500, due ৳500, status PARTIAL. Full settlement changes to PAID.
- Concurrent 2 payments of ৳700 against ৳500 due: at most one succeeds; invariant `paid <= amount` remains.
- Same `Idempotency-Key` retried after response loss returns one payment; same key different body yields 409.
- Shop A and B each have a `Rent` category; attempted foreign IDs cannot reveal or edit another shop's expenses, payments, CSV or reports.
- Cashier direct GET/POST/export denied 403, platform admin not an automatic merchant owner.
- Unpaid void audited; paid/partial void must reject; no actual cash refund is falsely recorded.
- Cross-day payment: incurred dated 6 Nov, paid dated 7 Nov => incurred on 6th, paid on 7th; report labels correct.
- Tampered money/invalid date/inactive category/expired subscription: rejected; 2,000 items paginated deterministically.
- Existing billing, inventory, subscription, Google sign-in, invoice print, BLE printer and SaaS Control Panel regressions pass.
- Desktop + 390px/320px mobile, A4/A5 voucher prints without app navigation; no horizontal page overflow.

**Current state of this file:** planning contract only. Nothing here proves feature implementation, merge, database mutation or production deployment.
