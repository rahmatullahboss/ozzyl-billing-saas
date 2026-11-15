# POS-ELEC-05 — Electronics Unit Serial & Warranty: A00 Integration Handoff

Date: 2026-11-15 (Bangladesh)
Repository: rahmatullahboss/ozzyl-billing-saas
Issue: #49
Branch: `task/pos-elec05-serial-warranty-20261115`
Baseline: `31d8e757a5f545039977db9cd517b646f4298dfc`
Status: **PARTIAL IMPLEMENTATION — NO GO for live serial tracking**.
No main merge; no deployment; no production migration; no Android binary release.

## Existing authorities reused

- `catalog_products`, `stock_movements`, `src/stock-repository.ts`: only canonical physical inventory ledger.
- `src/retail/purchase-routes.ts` and `purchase_receipt_lines`: exact GRN provenance, payable, cost, stock movement and idempotency.
- `src/order-stock-engine.ts`, invoice lines and handover lines: canonical reserve, partial handover, cancellation and stock movements.
- `sql/067_warranty_management.sql`, `warranty_coverages`, `warranty_claims`, `src/warranty-routes.ts` and `web/WarrantyManagement.tsx`: original invoice warranty and claim lifecycle.
- `web/retail/SupplierPurchases.tsx`, `web/main.tsx`, Capacitor shared WebView: same React web/mobile application; no separate Android engine.

## Implemented in this branch

1. An **UNNUMBERED** candidate schema `sql/candidates/pos-elec05-electronics-serial.sql` for brand/manufacturer/model profiles, opt-in per-product tracking, source-linked physical units, serial events, per-serial immutable original brand + showroom warranty terms, link to existing claims, FORCE RLS, shop-scoped composite FKs and exact-quantity deferred constraints.
2. Casefold-unique `(shop_id, serial_key)` across receipt/acquisition history; real GRN receipt line FK; no invented serial backfill; enable blocked when existing stock or reservation nonzero.
3. Domain helpers for validated serial batch (one exact unit/serial), transactional GRN capture, conditional available-to-sold/allocation, exact partial handover, release of undelivered allocation, delivered return quarantine, inspected restock, and G10 exchange composition. They NEVER post money or modify `stock_movements`; A00 calls them inside canonical transactions.
4. Supplier receipt contract and receiving UI accept serials per line ONLY with `OZZYL_ELECTRONICS_SERIAL_ENABLED=1`. A tracked product's GRN must include the exact count of true serials. Disabled means the old GRN path remains unchanged.
5. Owner-only serial product profile, serial search, provenance/history, claim visibility API. API registered but feature defaults OFF and requires applied schema.
6. Existing warranty claims for serial-tracked products verify delivered unit, original invoice line and active serial warranty before recording a claim. When OFF, the old claim INSERT SQL is preserved.
7. Responsive Bangla/English serial dashboard in existing Warranty & Service navigation; shared Web/Capacitor React. Reports can be printed or saved using browser print/PDF, but this is NOT proof of a native Android PDF exporter or original invoice serial print.

## Current release blockers / A00-owned integration

- **P0 — canonical sale contract:** wire serial identifiers from basic and advanced checkout into `allocateSaleSerials` inside original invoice+stock+payment+idempotency transaction. Add exact unit picker and scan UI for immediate sale, tracked delivery and multi-unit lines. Without this, tracked serial-enabled invoice posting is intentionally rejected by candidate deferred count guard.
- **P0 — canonical tracked order:** wire `handoverAllocatedSerials` with selected serials into each `invoice_handover_lines` transaction. Pass exact per-unit date and preserve partial delivery. Add serial release in cancellation; invariant must hold against double reservation.
- **P0 — returns, exchange, replacement:** integrate `quarantineReturnedSerials`, `releaseInspectedReturnSerial`, `bindExchangeSerialUnits` with G10 and existing return/reverse stock/financial writers, including full/partial refunds and supplier returns. Existing G10 financial rules, per-line return units, same-shop authority and invoice snapshots must remain canonical. Do not auto-post stock or money when service claim is approved. Approve `REPLACED` audit event contract and linking of original/replacement invoice/claim.
- **P0 — migration authority:** A00 reserves migration filename/sequence; reviews DDL with current branch + active migration collision, least-privilege grants, forced RLS and immutable histories. Candidate deliberately absent from `MIGRATION_FILES`; feature flag must remain OFF until applied and endpoints are connected. Test new migration forward/replay/checksum on isolated real upgraded PG18, not just minimal fixture.
- **P1 — invoices and service:** serial+dual-provider original warranty on existing invoice/print templates and secure customer invoice links; per-serial claims without requiring a separate legacy single-policy coverage; original unit repair/replacement history; no fake approval or financial effect.
- **P1 — catalog/category activation and inventory:** optional category-level opt-in, barcode/IMEI capture details, stock count/reconciliation and per-unit reports/export; existing quantity and variant SKU logic remain unchanged.
- **P1 — UI/UAT:** exact-unit selector in billing and handover screens, serial-specific return/exchange screen, Android build/device scanner and native PDF/receipt checks, actual browser screenshots, legacy regression in full actual app.
- **Important:** Current serial quantity guard counts AVAILABLE + ALLOCATED + RETURN_QUARANTINE as physically on hand. A00 must reconcile whether current canonical returns mark physical stock as present immediately or only after inspection. Unresolved policy → feature activation HOLD.
- **Important:** `warranty_coverages` is currently invoice-line based and starts on first tracked handover; new per-unit warranty snapshots solve serial timing but existing coverage claim route must be expanded for serialized products with no legacy coverage. No authority to invent historical coverage.
- **Important:** New `electronics_serial_warranties` rows capture immutable terms at each allocation, but a revised product policy may be changed; invoice/supplier provenance must not be rewritten. Test same-unit return/resale multi-coverage lifetime and warranty changes.
- **Important:** Receipt UI currently offers text-area serial input to all products when capability is active; backend verifies strict count for serial-tracked and rejects extraneous serials on untracked products. Future UI can query product-specific capability for better guidance.
- **Important:** Candidate `elec05` SQL was executed only against **synthetic minimal fixture** tables; full migration on the complete application schema is STILL SKIP.

## QA evidence (from this branch, not production)

| Scope | Result | Evidence |
|---|---|---|
| `tsx --test tests/electronics-serial-domain.test.ts` | **9 PASS / 0 FAIL** | exact GRN, duplicate, conditional sale, handover, exchange staging, quarantine |
| `tsx --test tests/warranty-management.test.ts tests/purchase-receiving-quantity.test.ts tests/agent05-g02-pack-order-return-pg.test.ts` | **12 PASS / 0 FAIL / 1 SKIP** | no expanded historical PG fixture in that run |
| `npm run typecheck` | **PASS** | strict TypeScript |
| `npm run build` | **PASS** | Vite Web + esbuild Fastify bundles; Rollup size warnings |
| PG18.6 isolated schema candidate | **PASS** | minimal synthetic fixture applied, DDL + triggers/RLS/grants compile |
| PG18.6 synthetic safety cases | **PASS** | old unprovenanced stock blocked; duplicate casefold; stock count deferred mismatch; resold unit rejected; shop-B RLS and cross-shop claim FK blocked; sold/return/quarantine/restock evidence and original warranty preserved |
| PG18.6 two-session sale race | **PASS** | winner transaction serial `UPDATE 1`, competing transaction `UPDATE 0` after waiting for row lock |
| Full PG18 migrated app, invoice/returns PG E2E, exchange+claim service flow | **SKIP** | core integration not completed and isolated migration via app runner not available |
| Browser screenshots / Human UAT / Android device / PDF printer | **SKIP** | feature OFF, no A00 integrated deployment; Web build does not certify runtime behavior |
| Production activation | **OFF / HOLD** | `OZZYL_ELECTRONICS_SERIAL_ENABLED` defaults OFF; no merge/deploy |

## Synthetic fixture commands used (no production)

1. Dedicated ephemeral Docker `postgres:18` with synthetic empty database.
2. Apply `tests/fixtures/electronics-serial-minimal-pg18.sql`, then `sql/candidates/pos-elec05-electronics-serial.sql` through `docker exec ... psql -v ON_ERROR_STOP=1`.
3. Run `tests/fixtures/electronics-serial-pg18-acceptance.sql`: all assertions/COMMITs succeeded.
4. Launch `tests/fixtures/electronics-serial-race-winner.sql` and `...race-loser.sql` as overlapping psql sessions: serial winner UPDATE 1, loser UPDATE 0, both exit 0.
5. Disposable PG fixture is NOT the full application schema, and proves no end-to-end checkout correctness.

## Coordination and merge discipline

A00 owns shared checkout, invoice/posting, handover, stock/return routes, migration number and final integration. Do not independently merge/cherry-pick without resolving source changes and preserving everyone else's work. No force-push. Keep `OZZYL_ELECTRONICS_SERIAL_ENABLED` unset/false until all above P0 items and dedicated PG18 app tests pass. Execute UI/Android UAT on integration SHA, not this unintegrated task branch.
