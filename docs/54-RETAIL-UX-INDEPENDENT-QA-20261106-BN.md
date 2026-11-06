# Ozzyl Billing — Retail UX implementation and independent QA
Date: 2026-11-06 (Asia/Dhaka). Baseline: 6ef2665. Feature branch: feat/retail-ux-cost-staff-delivery-20261106.

## Implementation (scope and owner constraints)
- Product Create/Edit: Owner may enter optional cost per unit (exact poisha), selling price and opening stock together. Existing product create/patch writes all in **one shop-scoped transaction**; explicit cost NULL = unknown, omitted cost on legacy API PATCH preserves value. Cost changes are audited (including creation with supplied cost). The Owner's normal products list projects cost only when role is OWNER; cashiers never select/receive cost and cannot mutate products.
- Form displays both cost/sale values and **illustrative** gross margin; not fiscal profit, historical COGS or landed cost. Category/cost maintenance remains unchanged.
- Staff: condensed status chips with counts, Owner can still invite, disable, reactivate and reissue safely with reasons. Existing staff membership/audit system unchanged. Cashier refund policy moved from Staff to Owner Settings under collapsed staff-permissions section.
- Due/Delivery: 4 prominent server metrics: outstanding balance, overdue balance, awaiting delivery and overdue delivery; monthly issued/received info under details with explicit basis. Server-side `attention` quick filters are applied in SQL before pagination, retaining default list URL. Selected order has native progress meters for paid and delivered quantities. No ledger/payment manipulation.
- Customer: selected customer starts a fresh quick bill; last purchase shown, existing phone identity warning recognizes +880/01 formats, keyboard ↑↓ Enter Escape selection and accessible combobox. Mandatory customer name/mobile and normal sale layout remain.
- No migration needed; baseline already has catalog cost column, Customer/Order schemas (022/023). No worker, Durable Object, second ledger, new dependencies or print/profile changes.

## Evidence
- Isolated repo `npm ci --no-audit --no-fund` PASS.
- `npm run typecheck` and `npm run build` PASS, main Vite bundle ~617.56 KB (performance follow-up only).
- Existing `npm test` 86 PASS / 0 FAIL / 12 SKIP (not all opt-in suites activated).
- Dedicated `node --import tsx --test tests/retail-catalog.test.ts` 1/1 PASS, including atomic cost/stock, NULL/omitted semantics, Owner vs cashier privacy, audit and historic invoice unchanged.
- The exact branch `OZZYL_RETAIL_BROWSER_QA=ux npx tsx scripts/verify-retail-qa.ts` PASS multiple times: 19 migrations twice, **94 PASS / 0 FAIL / 4 SKIP**, 21-table disposable local database restore, **5/5 Chrome acceptance** for cost+stock, Staff/Settings, tracked-order filters/progress and mobile, refund permission, Customer and Catalog/Print regression.
- `npm run test:ops` 4/4 PASS. `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities. `git diff --check`: PASS.
- Standard shared development DB reports `handover_read` grant stale despite 19 ledger entries; do not trust or modify it. All independent QA above runs isolated random DB on approved localhost PostgreSQL and drops it after testing.
- Synthetic browser screenshots and identities are QA data; none are Production evidence. Browser-generated files in docs/visual-evidence must not be staged with code.

## Release and known limits
- Same-user handoff/physical printer, nonempty real media recovery, high-volume product pagination, historical cost-of-goods, multi-currency, inventory supplier purchase workflow, and backup alert recipient remain separate scopes.
- Optional cost can be an input to present-day valuation but **not** audited historic profit.
- Final deployment requires clean Git SHA, non-force GitHub main push, fresh encrypted R2 offsite backup+checksum+isolated restored database preflight, prior image rollback tag, app-only Docker redeploy, live readiness/public signup, Owner/cashier/private cost contract verification on ephemeral QA only, and postdeploy offsite restore. Do not claim deployed without those gates.
