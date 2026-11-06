# Ozzyl Billing — Retail UX improvement plan and acceptance tracking
Date: 2026-11-06 (Asia/Dhaka)
Base: `6ef2665292bf952bc88081dad7ee90c29400e691`; isolated branch `feat/retail-ux-cost-staff-delivery-20261106`
Owner goals: product entry with cost price; cleaner Staff page; actionable Delivery infographic; existing Customer and New Bill remain simple; preserve multi-tenant and finance security.

## Evidence-based benchmark (official product docs)
- Shopify: Cost per item appears with product price and projected margin. Original order cost snapshots do not automatically change when default cost is edited. <https://help.shopify.com/en/manual/products/details/product-pricing/cost-per-item>
- Square: item creation centralizes name, price, SKU, inventory and categories; unit cost can be supplied while creating/editing item; supports stock accounting and COGS on richer tiers. <https://squareup.com/help/us/en/article/8335-create-and-edit-items> <https://squareup.com/help/us/en/article/8262-set-unit-cost-with-square-for-retail-purchase-orders>
- Lightspeed: supplier price is a per-unit purchase cost; landed cost and unit cost have distinct meanings; do **not** pretend current Ozzyl purchase price handles freight/FIFO. <https://x-series-support.lightspeedhq.com/hc/en-us/articles/50084017265819-Adding-products-with-variants>
- Shopify POS: staff permissions for customer creation/edit differ; avoid sending private cost data to cashier. <https://help.shopify.com/en/manual/your-account/users/roles/permissions/pos-permissions>
- Shopify POS: customer identity at checkout can be optional/recommended/required; Ozzyl's current verified customer-name-and-mobile requirement is a product rule and must not be silently relaxed. <https://help.shopify.com/en/manual/sell-in-person/getting-started/shopify-pos-from-admin/required-checkout-information>

## Confirmed existing UX defects (source audit)
1. `web/StoreTools.tsx` product create/edit form has selling price and initial stock, **no cost**. Existing owner-only `PATCH /retail/products/:id/cost` lives in Categories tab. This makes setup two-step and risks leaving unknown costs. Category panel itself is functional.
2. `web/main.tsx` Staff route includes a full, unrelated refund-permission form below staff invites. `StaffRestoreAction` repeats headings and large summary cards above a small team list.
3. `web/TrackedOrders.tsx` has 6 static-number KPI cards, no explicit actionable quick filters or per-order payment/delivery progress visualization.
4. `web/CustomerManagement.tsx` basic list/search/history works. Customer detail is read-only to cashier by design; preserve access policy and provide low-friction cues.
5. `web/CustomerPicker.tsx` phone-first lookup is good but duplicate/existing profile selection and keyboard accessibility need polish; do not change checkout-required customer rule without explicit owner approval.

## Implementation sequence and acceptance
| ID | Priority | Scoped change | Acceptance |
| --- | --- | --- | --- |
| UX-01 | P0 | Owner-only optional cost in the **same** create/edit product form; keep category panel cost editing for batch maintenance | One save creates product, stock and cost transactionally, exact poisha input, NULL=unknown, cost excluded from cashier DTO, rejects invalid/oversize input, no old invoice rewritten |
| UX-02 | P0 | Product create/update handler applies cost in existing tenant-scoped transaction, not a second browser PATCH; audited owner changes | No window of cost-null after save; existing API consumers without cost preserve old behaviour |
| UX-03 | P1 | Compact Staff page and move cashier refund policy to owner Settings | Single Staff heading, compact status filters and list, secure lifecycle actions unchanged, owner Settings shows permission, cashier cannot access |
| UX-04 | P1 | Delivery actionable 4 KPI + optional extra metrics, filter buttons and payment/delivery progress on selected order | All numbers from existing API; no fabricated overdue amount, no new GL/worker, filters work mobile/desktop |
| UX-05 | P2 | Customer directory and New Bill small usability improvements only | Duplicate identity warning, accessible selector and keyboard, preserve exact checkout validation and cashier restrictions |
| QA | Gate | Typecheck, unit/integration, independent browser E2E for products/staff/credit/customer and standalone QA PostgreSQL | All relevant tests green, enforce atomic cost/RLS and regression |
| REL | Gate | Merge/push only after clean-source tests, fresh encrypted R2 backup + checksum + independent restored-production-copy verification before schema/runtime mutation, deploy app-only if safe | No PR needed, preserve rollback image and unrelated agents' work; never claim deployment without live evidence |

## Explicit guardrails
- Fastify/PostgreSQL existing stack; no Hono migration, Durable Objects, queue, worker, new ledger or SaaS architecture.
- Cashier must **never** see or change product cost or owner refunds.
- Cost is not current sale-time COGS, historical margin, supplier receipt price, tax or actual payment expense. Product unit cost is a current default/valuation input; historical profit reporting remains separate.
- Existing normal full-paid quick bill remains primary; deferred/partial delivery remains opt-in, same idempotent/tenant scoped ledger.
- Preserve existing real invoice, customer/stock/financial data.
- Category grouping and existing invoice print/profiles unchanged.
- This is a plan, NOT implementation/deployment evidence. Update only after tests and live verification.
