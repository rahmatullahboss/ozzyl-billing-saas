# REST-01 / A11 — REST-01a design contract (docs-only, no runtime change)

- Agent: A00 direct (docs-only; no second checkout/ledger/auth/Android)
- Base: `280d1587` (`origin/main`)
- Scope: REST-01a discovery/design only. No schema migration, no route, no UI.

## Reuse anchors (verified)
- Catalog: `src/retail/catalog-routes.ts`, `src/retail/catalog-repository.ts`, `src/retail/catalog-schema.ts`, `sql/011_retail_catalog.sql`, `sql/029_catalog_measured_units.sql`.
- Canonical checkout: `src/app.ts` (`POST /api/shops/:shopId/bills`), `src/selling-unit-checkout.ts`.
- Held cart draft (not posting): `src/commerce/held-cart-routes.ts`, `src/commerce/held-cart-repository.ts`, `src/commerce/held-cart-contract.ts` (`postingAllowed:false`).
- Order/delivery: `src/order-delivery-routes.ts`, `src/order-delivery-schema.ts`, `src/order-delivery-repository.ts`, `src/order-stock-engine.ts`, `src/order-stock-types.ts`.
- Stock: `src/stock.ts`, `src/stock-repository.ts`, `src/selling-unit-stock.ts`.
- Print: `web/InstantPrintWorkspace.tsx`, `web/instant-print-thermal.ts`, `web/bluetooth-printer.ts`, `web/native-*printer.ts`, `web/TrackedOrderPrint.tsx`.
- Auth/tenant: `src/auth.ts`, `sql/001_init.sql` (OWNER|CASHIER only).

## REST-01a contract decisions (design gate)
1. **Feature policy:** shop-scoped Restaurant/Cafe preset + server-enforced capability flags; retail default unchanged; no UI-only gate.
2. **Roles:** target Owner/Manager/Cashier/Waiter/Kitchen minimum-permission matrix. Requires explicit migration + auth policy extension (A00 migration/ownership coordination). No client-only role.
3. **State machines (immutable audit events):**
   - Table: FREE|OCCUPIED|BILL_REQUESTED|CLOSED.
   - Ticket: DRAFT|OPEN|SENT_TO_KITCHEN|PARTIALLY_READY|READY|SERVED|BILLED|VOIDED/CANCELLED (reason required).
   - KOT: QUEUED|PREPARING|READY|DELIVERED|VOIDED (sequential revision, dedupe key).
   - Payment: existing canonical bill/payment states only; no parallel payment state.
4. **Boundary:** kitchen ticket != invoice/payment/cash/stock movement. Canonical bill posting remains only existing `/bills`; tracked-order remains existing order flow.
5. **Menu/modifier model:** categories/items/sizes/modifiers/add-ons/availability/price snapshots; tax/service-charge rule explicit per shop policy; no hidden price mutation.
6. **Concurrency:** revision/version CAS on ticket/table mutations; idempotency keys for send-to-kitchen/print/retry.

## Genuine gaps
- No restaurant domain tables/routes/state machines.
- Role model limited to OWNER/CASHIER.
- No KOT station routing/revision/dedupe model.
- No modifier/recipe/BOM linkage.
- No restaurant reporting.

## Dependencies / blockers
- A00: migration numbering, shared route/app wiring, shared file ownership.
- A01: GL/reporting boundaries if food-cost posting later.
- A02: ingredient procurement/GRN/stock.
- A05: storefront/courier only if delivery integrated.
- A08: VAT/service-charge/payment provider rules.
- A09: cross-domain BI only read-only.
- A12: mobile/print UX.

## Next safe slice
- REST-01a-SCHEMA-1 (after A00 claim): additive migration for shop restaurant setting + floor/table/ticket/KOT minimal tables with RLS/FORCE RLS, no posting side effects; isolated PG18 tests only.
