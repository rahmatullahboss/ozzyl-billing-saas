# G16-FINAL A00 handoff — branch / warehouse authority and runtime integration

Date: 2026-11-16 (Asia/Dhaka)  
Task branch: `task/g16-branch-warehouse-runtime-20261116`  
GitHub main baseline at branch creation: `58977612f274a9f42e10a4d84e90714545a99ad2`  
Task code: `11c70b361f08e695d5f51b8dc229b55e0b991a17`  
Task tests: `ef0041a94995df1b09f926dc146c68719b23570b`  
**Status: SOURCE-ONLY PREPARATION; runtime NOT activated; A00 approval pending.**

## Existing work reused; no second stock writer

- G16 PR #53 merged the 18-test `shared/g16-location-transfer-guards.ts` pure B2/B4 quantity and conservation guards. **Do not duplicate it.**
- `src/db.ts` retains shop-scoped `scopedTx` and transaction-local `app.shop_id`.
- `src/auth.ts` retains membership and subscription checks. Branch grants are *additional* restrictions, never an OWNER permission upgrade.
- `src/stock-repository.ts`, `src/stock.ts`, `src/order-stock-engine.ts`, `src/order-delivery-routes.ts` and existing refund/purchase workflows own all real stock effects.
- `src/retail/cash-shift-routes.ts` and `src/retail/cash-shift-repository.ts` own physical drawer entries.
- Latest reviewed migration manifest ends at `086_auth_session_delete_lockdown.sql`, with historical numerical gaps and reserved candidates. **A00 alone assigns next migration number.**
- Historical design: `docs/G16-B1-BRANCH-IDENTITY-AUTHORIZATION-SECURITY-DESIGN-20261111-BN.md`, `docs/G16-B2-LOCATION-STOCK-CUTOVER-RECONCILIATION-20261111-BN.md` and `docs/G15-G16-FUTURE-OFFLINE-MULTIBRANCH-ADR-20261111-BN.md`.

## Newly implemented on isolated task branch

`shared/g16-branch-warehouse-contract.ts`:
1. Shop/branch/current grant validation for OWNER/CASHIER; denies unrelated shop, revoked cashier and owner-only approval from cashier. These checks are **preflight only**; the DB must recheck locked membership/grant rows for each posting.
2. Conservative legacy cutover validation: writer-fence epoch, source event watermark, physical-count evidence, location counts equal legacy physical, invoice-line reservations sum exactly to legacy reserved, one verified source per active line, quarantine excluded from saleable reservation.
3. Same-shop transfer route validation and terminal-state correctness; full receipt cannot be marked complete when approved units were never dispatched, or dispatched goods are unresolved.
4. Idempotency preflight for unique claim/replay; SQL uniqueness, immutable events and atomic writer are still required.
5. Existing G16 guard provides dispatch/receipt/conservation and integer base-unit plans. No data storage/SQL mutation is in the new shared module.

**QA evidence:** On isolated Linux QA clone `/data/pos/g16-runtime-qa-20261116`, relevant new and existing G16 source files copied exactly from task GitHub branch: `node --import tsx --test tests/g16-location-transfer-guards.test.ts tests/g16-branch-warehouse-contract.test.ts` = **46/46 PASS**; `npx tsc --noEmit` = **PASS**. This QA checkout was cloned from older A00 source (`fb220c32...`), then target G16 source files were copied; it is **not a complete latest-main exact-SHA combined QA**. New tests alone 28/28 PASS. No real PG18/Chromium/Android tests have been run; do not infer production readiness.

## A00 schema decision required (NO numbered migration here)

The authoritative model must preserve `shop_id` for tenant/FORCE-RLS and add:
- `branches` and `branch_grants` (or reviewed existing `branch_memberships` naming), active/revision, composite shop FK to existing memberships; append-only `branch_access_events`. Shop OWNERS can manage their branches; cashiers must have an active branch grant; grant revocation serializes against financial posting.
- `inventory_locations` (store/warehouse/quarantine, active and optional branch association), `location_stock` (unique shop/location/product with 0 <= reserved <= physical, integer base units), immutable location events with globally unique source identity, and tracked invoice-line source-location reservations.
- `transfers`, `transfer_lines`, `transfer_events`, `transfer_receipts`, and a uniquely keyed in-transit quantity (not a second sellable location). Composite same-shop FKs; append-only disposition evidence and one real canonical stock movement per logical event.
- Per-shop `stock_authority_epoch`, cutover evidence digest, final source watermark and replay/rollback fencing. Shadow compare old shop-wide totals with new location rollup, NEVER independently write both.
- Additive branch attribution for new invoice issuance, physical delivery/return, collection, refund and cash drawer/shift; historical facts without proof stay UNATTRIBUTED, not manufactured.
- Role privilege plan: app LOGIN non-owner/non-BYPASSRLS; narrowly scoped authenticated privileged writer for branch administration if necessary. The existing generic app must not receive arbitrary grant/transfer write rights.
- All tables enforce FORCE RLS, shop composite FKs, immutable-event uniqueness, bounded transaction and lock order. No historical migration edits.

**Cutover requires** actual counted single-site opening and individually evidenced open reservation origins. Multi-site shops with only a shop-wide balance remain HOLD. The source event watermark must be fenced so a concurrent old stock writer cannot race the switch. Shops without activated flag retain their current stock, invoices, reports, staff and cash workflow exactly.

## Proposed HTTP API contract (A00-owned registration; NOT currently registered)

All paths are `/api/shops/:shopId`; UUID params validated. No cross-shop operations. Current shop/session/subscription and current branch grant rechecked in the same `scopedTx` as any posting. Mutations require a stable `Idempotency-Key` and payload digest; same key/different body => 409; uncertain COMMIT => read idempotency evidence, never send a new stock event by guess.

| Endpoint | Actor | Request / response contract |
|---|---|---|
| GET `/branches` | OWNER; CASHIER own grants | `[{id,code,name,active,revision}]`; cashier does not see others' grants/financials |
| POST `/branches` | OWNER | `{code,name}` => `{id,revision}`; no inventory opening implied |
| PATCH `/branches/:id` | OWNER | `{name?,active?,expectedRevision}`; fail if disabling with unsafe open transfers/shift |
| GET `/branches/:id/access` | self | Minimal `{branchId,allowed,capabilities,revision}`; no employee directory |
| PUT `/branches/:id/grants/:userId` | OWNER | `{active,expectedRevision}` => new revision and immutable audit |
| GET/POST `/inventory-locations` | scoped read/OWNER write | `{id,branchId?,kind,active}`; never arbitrary cross-shop relation |
| GET `/inventory-locations/:id/availability` | authorized branch | `{productId,physicalBase,reservedBase,availableBase,authorityEpoch}`; quarantine unavailable |
| POST `/inventory-transfers` | granted requester | `{sourceLocationId,destinationLocationId,lines:[{productId,requestedBase}],reason}` => REQUESTED |
| POST `/inventory-transfers/:id/approve` | OWNER | `{lineApprovals,expectedRevision}` => APPROVED; owner may reject |
| POST `/inventory-transfers/:id/dispatch` | authorized source operator | `{lines:[{lineId,dispatchBase}],expectedRevision}` => DISPATCHED and atomic source debit + in-transit credit |
| POST `/inventory-transfers/:id/receipts` | authorized destination operator | `{lines:[{lineId,acceptedBase,quarantinedBase,lostBase,returnedBase}],inspectionEvidence,expectedRevision}` => PARTIALLY_RECEIVED or RECEIVED; in-transit debit and exactly one destination/quarantine/source-return event each |
| POST `/inventory-transfers/:id/cancel` | OWNER | Only pre-dispatch without reversal; after dispatch require compensating, audited return-to-origin |
| GET `/inventory-transfers/:id/events` | authorized branch / OWNER | Immutable events, actor, effective server timestamp, disposition and source event links |
| GET `/reports/branch-summary?branchId=...` | OWNER all or authorized redacted cashier view | Branch issue/delivery/collection/return dates remain distinct; OWNER shop-wide aggregate from existing reader |

For transfers, dispatch is NOT sale/payment/COGS. A dispatched item is in-transit, **not sellable**. Partial receipt cannot create a full transfer completion. Physical damage/quarantine cannot be marked saleable until separately inspected and released with audit. Lost goods require approval and explicit conservation adjustment. Never count the same movement twice in shop totals.

## React Web + Capacitor Android contract

Reuse the existing React/Vite shell inside Capacitor: shared route/hooks/components, no independent Android business logic. Owner navigation: **Branches**, **Warehouses**, **Stock by Location**, **Transfers**, **Branch Reports**, **Access**. Cashier: current assigned branch indicator, own allowed stock/transfer requests and receiving only within capabilities; no global totals or grant editor.

- Branch selector resets on account/shop change, logout, grant revocation and branch deactivation; stale selected branch is never silently accepted on POST.
- Transfers have a readable stepper (Request → Approval → Dispatch → Partial/Final receipt), outstanding in-transit balances, shortage/damage/return reasons, one-tap scanner/product search using existing catalog and selected-unit input.
- Detail view clearly separates saleable vs reserved vs quarantine vs transit, and cash shift/collection location vs original sale branch.
- Mobile supports narrow stacked form; Android shares same authenticated API and never caches authority as durable offline permission.

**Do not expose UI as working before** schema + complete routes, grants, canonical stock/writer changes, and exact combined QA are approved.

## Required A00 integration & certification gate

1. Read latest `origin/main`, exact candidate SHAs and live applied migration ledger (read-only); resolve schema naming and immutable forward-only number.
2. Have Auth/Inventory/Orders/Finance/Android owners review ownership. Integrate through A00 only: ordered lock hierarchy and one canonical stock writer; guard every stock-changing writer (bill, reserve, handover, return/void, supplier receipt/return, stock adjustment, damage, count, optional/pharmacy).
3. Implement and approve transaction-scoped branch grant writer and authenticated revocation concurrency lock; branch create/deactivate with audit.
4. Implement actual location SQL, measured-stock cutover, invoice reservation lineage, source epochs, transfer event posting, exact integer conservation, branch billing/cash/shift/report attribution; branch Web/Android screens.
5. Real **PostgreSQL 18** disposable fresh and replay migrations + shop RLS and composite-FK negative tests; concurrent last-stock checkout vs transfer; revoke vs checkout; duplicate dispatch/receipt; zero double-count; stock reservation/partial return/return-to-origin; cross-shop; tracked and untracked products; rollback after failed receipt; single-branch flag-OFF parity.
6. Focused browser and Capacitor Android QA, then independent A00 exact-SHA review. Keep G16 flag OFF until all mandatory gates PASS and authorized pilot.
7. A00 only merges/deploys. This branch has **no main merge or production deployment**.

### Current unresolved blockers

- A00 has not yet assigned or approved the G16 schema contract/migration number.
- No production-safe writer authority switch; no branch-aware financial or stock posting.
- No live branch/warehouse endpoints, React/Android UI or real PG18 tests in this task branch.
- Multi-site opening physical counts and original reservation location evidence are not available.

**Therefore this is a tested source-only G16 safety increment, NOT G16-FINAL release certification.**
