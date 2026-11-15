# G16 — A00 schema/authority approval submission (2026-11-15)

**Status:** DESIGN SUBMITTED / A00 DECISION PENDING. **No production activation, migration, runtime writer, merge, or deployment.**  
**Source baseline:** GitHub main 31d8e757a5f545039977db9cd517b646f4298dfc (2026-11-15).  
**Owner:** G16 isolated contributor; **A00 alone owns** contested SQL version reservation, shared financial/stock integration, sign-off and release.  
**File ownership of this submission:** this document only. Feature flags remain OFF.

## 1. Existing work to reuse (verified against the source baseline)

- Main already contains the G15/G16 combined ADR, G16 B1 authorization design, G16 B2 stock cutover design, Agent14 foundation handoff and Agent14 foundation tests. This submission refines them; it does not supersede their security gates.
- The existing **task/g15-g16-architecture-design-20261111** branch also contains **docs/G16-B3-BRANCH-FINANCE-CASH-ATTRIBUTION-20261112-BN.md** and **docs/G16-B4-WAREHOUSE-TRANSFER-IMMUTABLE-MOVEMENT-DESIGN-20261112-BN.md**. Those are the prior detailed B3/B4 contracts (18 and 20 future test cases respectively), not implemented runtime. Reuse their event-origin, restricted physical-refund and transfer state/evidence rules rather than inventing a competing architecture. They are not assumed merged into main.
- **src/db.ts**: scopedTx establishes transaction-local app.shop_id; pool connections must never carry session-level tenant scope. Keep shop_id as the sole tenant/RLS boundary.
- **src/auth.ts**: active OWNER/CASHIER shop membership and revoked-invite checks. **src/branch/branch-grant-repository.ts** is a read-only candidate checking transaction scope, current membership, active branch and cashier's active branch membership. No live branch writer/route is registered.
- **docs/agent14-candidates/g16_branch_grants_UNNUMBERED.sql**: proposed branches and branch_memberships, composite tenant FKs, FORCE RLS, SELECT-only ozzyl_app. It has *no manifest entry* and is **not a migration**. The older B1 narrative calls this concept branch_grants; the actual candidate and reader use branch_memberships. A00 must choose and lock one canonical name, then reconcile grants and schema before implementation.
- **src/app.ts**, **src/stock.ts**, **src/stock-repository.ts**, **src/order-stock-engine.ts**: shop-level catalog_products.stock_on_hand/reserved_pieces, invoice and idempotency transaction, tracked order reservations, sorted product locks, immutable stock_movements. These remain authoritative until a coordinated inventory epoch switch. No new checkout or stock engine is permitted.
- **src/retail/purchase-routes.ts**, **src/retail/cash-shift-repository.ts**, **src/retail/cash-shift-routes.ts**: supplier receiving/returns write physical stock; cash shifts are currently unique open by shop and cashier, and immutable drawer events link payment evidence. Do not attribute bank/mobile/provider money as physical drawer cash.
- **src/migration-manifest.ts**: current main includes migrations through 086, with gaps and candidate namespace concerns. The older G16 ADR's reference to 055 is historical. **No number, especially 070–079 or 087, is assumed available** without A00 comparing live migration identities, SQL SHA256 and all active task branches.
- One Fastify/PostgreSQL backend, React/Vite frontend and Capacitor Android shell. No second API, ledger, RLS tenant, native checkout or transfer-finance engine.
- Existing test entrypoints: tests/agent14-foundation.test.ts, scripts/agent14-pg18-qa.ts. The older Agent14 handoff documents 12 foundation tests and 7 disposable PG18 checks on its *historical* baseline; this is **not** proof of complete G16 on current main.

## 2. A00 architecture decisions to approve (all PENDING)

| ID | Decision / proposed safe default | A00 acceptance required before |
| --- | --- | --- |
| D01 | shop_id is tenant; branch_id is an **additional authorization/attribution** scope, never a tenant. All new business rows carry shop_id with composite FKs and FORCE RLS. | B1 schema |
| D02 | Canonical table name **branch_memberships** to match main reader and unnumbered SQL; separate narrowly privileged authenticated OWNER grant writer; ozzyl_app remains SELECT-only on branch identity/grants. Revocation checked/locked on each mutation. | B1 grants writer |
| D03 | OWNER may manage own shop branches; CASHIER requires explicit active assignment. No implied cross-branch access, no platform-admin financial inheritance. Disable branch blocks new posting but not historical reading by eligible owner. | B1 routes |
| D04 | One verified default branch and SALEABLE location for single-site shops; warehouses may be branch-associated or shop-level. Source location cannot be inferred from a user-selected branch without verified physical stock provenance. | B2 cutover |
| D05 | Shop-wide catalog identity and optional track_stock retained; saleable availability is per-location physical minus reserved. One **authoritative** post-cutover location ledger and read-only shop aggregate, not two independently writable inventory balances. | B2 stock integration |
| D06 | Preserve shop invoice numbering initially. Invoice issue branch, stock source location, handover/return location, payment collection branch and actual cashier drawer branch are different immutable attribution facts. | B3 checkout/cash |
| D07 | Reconcile prior B4 **transfer_orders / transfer_order_lines** proposal with this submission's **branch_transfers / branch_transfer_lines** names before SQL; transfer requires explicit request, authorization, approval and separate dispatch/receipt evidence. No transfer between shops; no transfer of reserved stock; owner-approved adjustment for damage/loss. Default no self-approval for dispatch. | B4 transfer writer |
| D08 | Per cashier at most one open physical shift across branches during first pilot. A branch switch with an open drawer requires close/reconcile; historical closed shifts remain immutable. | B3 cash shift |
| D09 | Existing actor-scoped bill idempotency must be versioned/bound to shop + actor + branch + source location + normalized original payload; replay of historical unbranched requests retains original semantics. | B3 checkout |
| D10 | Runtime G16 flag OFF until restored-copy reconciliation, human physical counts, PG18 authorization/concurrency, report parity and Web/Android UAT all pass at the **combined** integration SHA. | Any activation |

**HOLD rule:** An unresolved decision means the dependent stage cannot change SQL, stock writers, cash writer or production. A00 should record explicit approved/changes requested/denied per D01–D10, with signed code/DDL owner handoffs.

## 3. Proposed relational authority (design, not executable DDL)

Every relation below is **proposed**, not a claim of existing schema. Use non-null shop_id, composite tenant FKs, constraints, FORCE RLS and least-privilege grants. Creation/changes to branch authority occur via independently audited, authenticated privileged command—not generic branch UPDATE privileges.

| Relation | Proposed identity and evidence | Writer / invariant |
| --- | --- | --- |
| branches | (shop_id,id), unique (shop_id,normalized_code), name, active, revision, default flag | OWNER command only, audit each change, no moving between shops |
| branch_memberships | (shop_id,branch_id,user_id), active, grant_revision, granted_by, revoked_at | Dedicated OWNER-authorized writer; composite branch and shop membership FKs; explicit revocation |
| inventory_locations | (shop_id,id), branch_id nullable, type SALEABLE/WAREHOUSE/QUARANTINE, active, revision | OWNER inventory command; location cannot change shop or rewrite history |
| location_stock | (shop_id,location_id,product_id), physical_base BIGINT, reserved_base BIGINT, revision | 0 <= reserved <= physical, product-specific integer base units; no negative available |
| line_location_reservations | (shop_id,invoice_id,line_id,source_location_id), reserved_base, revision | Each open line reserve reconciles to a pinned source; no split across locations in first pilot |
| location_stock_events | (shop_id,id), source_event_kind/id unique by shop, location/product, before/after, delta, actor, reversal_id | Append-only; full provenance to canonical movement or transfer; no independent second stock debit |
| branch_transfers | (shop_id,id), source_location_id, destination_location_id, requester/approver, status, version, request digest | Same-shop composite FKs; cannot transfer a location to itself; status/CAS and actor rights checked |
| branch_transfer_lines | (shop_id,transfer_id,line_id), product, integer base requested, approved, dispatched, received, damaged, lost, returned | Per-line quantity bounds, immutable snapshot unit; no free-form floating quantities |
| branch_transfer_events | (shop_id,id), transfer_id, action, event_key, actor, source/destination, quantity, recorded_at, reversal ref | Append-only unique (shop_id,transfer_id,action,event_key), immutable effects and audit |
| cutover_authority_evidence | (shop_id,epoch), source watermark, counts/digest, approved mapping, state, actor/time | Exactly one source-of-truth epoch, no silent dual-write; owner-signed physical evidence |

**Important constraint:** The existing historical stock_movements and invoice/payments remain immutable. New events must be linked to the original canonical writer within the same scoped transaction and never both independently update catalog shop stock and location stock after the epoch switch. Aggregate display must not be confused with write authority.

### Authorization protocol, inside each mutation transaction

1. Authenticate server session and resolve trusted shop actor; begin scopedTx(shopId) with transaction-local app.shop_id. Never trust request branch_id as session context.
2. Lock/recheck active shop membership, invite revocation, subscription, branch grant **and revision**, active branch/location. OWNER cannot cross shop; CASHIER cannot elevate via a forged branch ID. A revoked grant before lock acquisition must block posting.
3. Validate all shop+branch/location+product references through composite foreign keys and current mutable policy; use sorted lock keys (shop, location, product) after parent invoice/transfer locks.
4. Claim existing idempotency scope with a canonical action/hash; same request/action/key returns same committed response, same key with changed body returns conflict. Unknown COMMIT outcome requires read-only status/replay; never blindly generate a new key.
5. Execute one transaction with balance, movement, reservation/transfer, invoice/cash attribution and audit evidence. A failed step rolls back all linked changes. Do not post cash/payment for a non-financial transfer.

### Transfer state and conservation

**REQUESTED -> APPROVED -> DISPATCHED -> PARTIALLY_RECEIVED / RECEIVED**. Cancellation before dispatch may release pending intent; after dispatch use an explicit RETURN_TO_ORIGIN or RECONCILIATION_REQUIRED event, never erase dispatch. Partial acceptance, damaged, lost and rejected quantities require actor, reason and immutable evidence.

For each transfer line, every quantity is an exact integer in the product's base unit:

- 0 <= received + damaged + lost + returned <= dispatched <= approved <= requested.
- Source on-site physical decrements **once at dispatch**; in-transit increases by the same amount.
- At receipt, in-transit decreases by the *confirmed accounted quantity*, destination saleable increases only by accepted good quantity; damaged moves to verified quarantine or explicitly accounted loss, never directly to saleable stock. Unresolved transit remains outstanding.
- On-site physical + in-transit (+ explicitly tracked owned quarantine, if separated) conserves owned product units except explicit audited damage/loss disposal. An event cannot be applied twice, even after retry or concurrent receiving.
- A warehouse or branch cannot dispatch units needed for open orders. Over-receipt, negative stock, duplicate event, wrong-shop transfer, unauthorized location, closed branch, stale transfer version => reject/rollback.

**A00 must decide damaged/lost recognition:** whether damaged units remain owned in QUARANTINE until disposal and when lost goods are expensed; this is an inventory/cost accounting decision, not automatic invoice revenue or provider payment.

## 4. Required integration boundaries

- **Checkout (A00 + Billing/Stock owners):** branch choice resolves an authorized *source location*, captures immutable issue branch and source allocation; checks product availability under original canonical checkout lock; reuses invoice, exact money, idempotency and stock writer. Existing requests without branch continue only on flag-OFF shops or the verified single default branch in a backward-compatible manner. No branch stock writer can activate while any order/return/receipt path still writes the old aggregate independently.
- **Tracked orders (Agent 06):** source location pinned at reservation; partial handover and cancellation refer to that reservation; cross-branch return receives into the *actual receiving* location without rewriting the original sale. Unit snapshots, reserved bounds and product identity remain immutable.
- **Purchases/stock (Agent 05):** purchase receive, supplier return, count/correction, damage, untracked products, measured units and pharmacy SKU/batch expiry all receive explicit inventory epoch coverage. Agent 11 signs any pharmacy-specific location policy.
- **Cash/finance (Agent 08):** append immutable branch attribution to cash shifts and drawer events, not overwrite historical payment data. Actual cash collection branch can differ from invoice issue branch. Bank/mobile/provider amounts remain distinct. Owner consolidated totals must equal sum of properly attributed branches plus historical UNATTRIBUTED, with no double-counting transfers as revenue.
- **Reports (A00 + owners):** server-authorized branch filter, transactionally consistent read-only snapshots. Per-branch and consolidated invoice, stock, transfer-in-transit, cash drawer, collection, refund and COGS reports use correct event date and original authority; no leakage through exporting or broad summary endpoints.
- **Web/Android:** reuse existing React components and Capacitor shell. Branch picker is an input hint, never an authorization source. Clearly display selected active branch, permitted location stock, in-transit and reconciliation pending; force refresh on grant revocation. Do not stage financial transfer offline under G15.

## 5. Migration and failback (all proposals, NOT applied)

1. **P0 design / approval:** A00 reconciles applied PG migration filename + SHA ledger, current main (through 086), every task candidate and D01–D10. Reserve numbers and exact owner file map; no guessing free numbers.
2. **B1 branch identity, read-only-first:** forward-only additive branches/memberships with composite FKs and FORCE RLS. Verify generic runtime app role has no INSERT/UPDATE/DELETE on grants. Release only approved authenticated management/selector queries, with flag OFF for financial use.
3. **B2 location schema / shadow:** add location and event schema behind OFF feature flag. On disposable restored PG18 copy, inventory all SKU physical/reservation rows, active invoice-line holds, handovers, purchase receipts, returns and damage. Verify owner-counted default location; if origin/stock is unknown mark UNATTRIBUTED/UNKNOWN_PROVENANCE, **never invent distribution**.
4. **B3 authority epoch cutover:** freeze/fence all enumerated old inventory writers, replay watermark and exact opening balances, link reservations, atomic mode flip to ONE canonical location stock writer with read-only shop aggregate. Audit invoice issue/handover, supplier/returns/void/damage paths; reject any legacy writer crossing the epoch.
5. **B4 transfer lifecycle:** implement approval, dispatch/in-transit, receipt, damaged/lost, return/reversal, audit and idempotency via a single existing inventory transaction boundary. No external settlement.
6. **B5 checkout, cash and reports:** branch attribution and grants end-to-end; preserve old shop invoice number, exact minor units, old history, cash-shift immutability and old-request replay semantics. Web and Android operator acceptance.
7. **B6 pilot, still independently gated:** 2-shop/2-branch nonproduction UAT, restored-copy rollback/failback proof, explicit A00 release authorization and published QA matrix. G16 OFF in production until that separate decision.

**Failback:** Before any location event is posted, an approved fence/disable might be reversible. After posting, old shop-wide stock cannot simply be re-enabled; reconcile forward from immutable location+transfer evidence. Never destructive down-migrate historical financial/stock facts. Keep the existing scheduled backup process separate from source work.

## 6. PG18 and adversarial QA acceptance matrix

**Status on this 2026-11-15 documentation submission: NOT RUN on new code.** Existing Agent14 12 unit and 7 PG18 foundation checks are historical, source-only evidence—not transfer/cutover certification. Actual stage SHAs require local isolated PostgreSQL 18; no GitHub-hosted tests, production write or fabricated outcome.

| ID | Expected test in isolated PG18 | Stage |
| --- | --- | --- |
| G16-01 | Two shops, identical product codes and branch names; FORCE RLS + composite FKs deny cross-shop read/write/transfer | B1,B4 |
| G16-02 | Cashier limited to branch A; forged branch B, warehouse ID, owner-only action all deny | B1,B3 |
| G16-03 | Revoked branch grant versus concurrent checkout/transfer: serialization yields either authorized old commit or rejection, never post-revocation unauthorized commit | B1,B3,B4 |
| G16-04 | Default one-branch migration equals verified stock and open reservations, money/report totals unchanged, old invoice IDs preserved | B2 |
| G16-05 | Unknown stock provenance/physical count mismatch blocks authority epoch; no auto-created saleable stock | B2 |
| G16-06 | Old/new writer race around cutover fence: exactly one authority accepts each event | B3 |
| G16-07 | Two buyers plus transfer/damage competing for last units: locked outcome cannot oversell or spend reserved stock | B3,B4 |
| G16-08 | Partial dispatch and partial receipt, quarantine, lost and return-to-origin conserve physical plus outstanding transit | B4 |
| G16-09 | Exact duplicate dispatch/receipt/cancel event and lost-COMMIT replay have one stock effect and one audit event | B4 |
| G16-10 | Altered payload with reused idempotency key => 409; stale transfer version => 409 and no movement | B4 |
| G16-11 | Interrupted transfer step, SQL exception or transaction timeout => rollback all stock, transit and event effects | B4 |
| G16-12 | Per-branch cash shift open/close, refund, later collection and consolidated report show actual event branch/date with parity | B5 |
| G16-13 | Measured-unit conversion, multi-UOM snapshots, untracked sale and tracked partial handover preserve exact base units | B3,B5 |
| G16-14 | Old client request/Android restart, revoked session, branch switch and browser visibility deny stale privilege; no phantom posted sale | B5 |
| G16-15 | SQL apply/replay checksum, minimum-privilege app role, failure restart, restored-copy failback, report p95 and lock budgets | B1–B6 |

Every test report must record **command, exact task SHA, tested integrated SHA, PG major version, disposable DB name, PASS/FAIL/SKIP and exclusions**. Use focused stage QA; rerun the affected combined-SHA PG/regression subset at integration, not unrelated historic suites.

## 7. Handoff and approval protocol

- **A00:** approve/change/deny D01–D10; validate canonical schema names, migration namespace, security definer/dedicated writer contract and cutover authority; own shared app route/migration manifest/checkout/cash integration and final independent QA.
- **Agent 05 (inventory):** location rows, stock/event exact quantities, old stock call-site inventory and reconciliation math.
- **Agent 06 (orders):** reserve/handover/return source location lineage and stale/cart protections.
- **Agent 08 (finance):** immutable drawer/payment attribution, per-branch totals and consolidated parity.
- **Agent 11 (pharmacy):** product batch/expiry and storage locations, if enabled.
- **Agent 13 (PG/migrations):** migration SHA reservation, FORCE RLS/grants, native PG18 concurrency/recovery and safe forward-only rollout.
- **G16 feature contributor:** after documented A00 approval, land each non-overlapping phase on separately reviewable branches with exact changed file list, SHA, focused QA and signed handoff; never merge or deploy independently.

**Open blocker:** No A00 approval recorded in this submission. Therefore **only design documentation is authorized now**. There is no new schema, no branch stock balance, no dispatched transfer, no live branch checkout, no migration and no production effect.
