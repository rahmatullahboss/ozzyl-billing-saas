# Agent 14 — G15 Offline POS Sync + G16 Multi-branch/Warehouse Architecture (P2)

**Prepared:** 2026-11-11 (Asia/Dhaka) · **Source baseline:** GitHub `main@959e8d9b8684f6aa6c06a78d0ece0467b1d3115a` · **Owner:** Agent 14, design/research only · **Decision:** **NO-GO for implementation and production activation** until A00's explicit P2 authorization and the gates below.

> **Evidence distinction:** This is a proposal. It changes no financial route, SQL schema, UI, Android native code, local/prod database, or runtime feature flag. Existing POS is online-authoritative; G15 and G16 remain OPEN in [Gap Master](73-UNIVERSAL-RETAIL-GAP-MASTER-20261109-BN.md) and [Gap Checkpoint](78-UNIVERSAL-RETAIL-GAP-CHECKPOINT-20261109-BN.md). Docs-only branch creation is not a deploy. Current main source supersedes historical snapshots.

## 1. Audit and reuse map

| Boundary | Verified source / status | Mandatory reuse and design effect |
|---|---|---|
| App architecture and tenancy | [AGENTS](../AGENTS.md), [guardrails](50-ENGINEERING-GUARDRAILS-BN.md), [ADR](02-ARCHITECTURE-ADR.md), [DB model](03-DATABASE-TENANCY.md), `src/db.ts`, `src/auth.ts` | One Fastify + PostgreSQL 18 modular monolith, React/Vite and one Capacitor Android shell; shop-scoped `set_config('app.shop_id', ..., true)` in transaction, membership checks and RLS. No new backend, Redis, queue or database-per-tenant. |
| POS server authority | `src/app.ts`, `src/order-delivery-routes.ts`, `src/order-delivery-repository.ts`, `src/stock.ts`, `src/order-stock-engine.ts` | Preserve server-computed exact money, immutable invoice/payment/handovers, same-transaction idempotency/audit and sorted stock row locks. Keep physical stock, reserved stock and actual handover distinct. |
| Current browser checkout | `web/main.tsx`: `submit()` stores `inFlight` idempotency key/body until server `POST /api/shops/:shopId/bills` acknowledgement; `heldSales` are memory-only. | Current held cart is not a durable offline sales queue. Unknown response must not be treated as a failed or completed sale. Agent 06 owns persistent draft/hold cart work; Agent 14 must not duplicate it. |
| Guest Invoice Maker | [Global invoice contract](INVOICE-MAKER-WEB-CAPACITOR-20261111-BN.md), [mobile handoff](MOBILE-INVOICE-INTEGRATION-HANDOFF-20261111-BN.md). `web/GuestInvoiceMaker.tsx`, `web/guest-invoice-store.ts`, `shared/guest-invoice-contract.ts` and [P1 evidence](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/task/global-invoice-maker-free-mvp-20261111/docs/mobile/GUEST-INVOICE-MAKER-P1-20261111-BN.md) verified on **task branch**, **not present on audited main**. | Guest saves IndexedDB local drafts, provisional `LOCAL-` ID, explicit SHA-256 integrity backup, PDF/print. No POS posting, verified payment or stock effects. Backup checksum is **not encryption**. Invoice Maker Agent 03 owns this feature; do not modify it. |
| Cash and reports | `src/retail/cash-shift-routes.ts`, `src/customer-routes.ts`, existing owner-only report services | Cash drawer, recorded payment, provider settlement and revenue are not synonyms; financial reports use event date and authorized scope. Agent 08 owns reconciliation. |
| Migration history | `src/migration-manifest.ts`, `src/migrate.ts` | Canonical main manifest currently ends at `055_cogs_evidence_sidecar.sql`; 056–059 Dealer/Consent candidates may exist outside the canonical manifest. **Reserve no number** without A00's forward-only ledger reconciliation. |
| Shared Android | [Web/Android reuse runbook](mobile/WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md) | Same React business logic; Capacitor native storage/crypto/connection status are adapters, not independent financial engine. |

**Audit limitation:** GitHub source/branch documents inspected; no local PostgreSQL, emulator or production checks executed for this docs-only phase. Main, task branch and production rollout remain separately identifiable. Some older documentation says Android/Guest features are unmerged; Android is in main, Guest P1 is task-branch evidence.

**Pinned source links:** [POS checkout `src/app.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/959e8d9b8684f6aa6c06a78d0ece0467b1d3115a/src/app.ts), [browser submission `web/main.tsx`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/959e8d9b8684f6aa6c06a78d0ece0467b1d3115a/web/main.tsx), [tenant transaction `src/db.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/959e8d9b8684f6aa6c06a78d0ece0467b1d3115a/src/db.ts), [membership `src/auth.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/959e8d9b8684f6aa6c06a78d0ece0467b1d3115a/src/auth.ts), [stock engine `src/order-stock-engine.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/959e8d9b8684f6aa6c06a78d0ece0467b1d3115a/src/order-stock-engine.ts), [migration manifest `src/migration-manifest.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/959e8d9b8684f6aa6c06a78d0ece0467b1d3115a/src/migration-manifest.ts) and [Guest P1 candidate storage](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/task/global-invoice-maker-free-mvp-20261111/web/guest-invoice-store.ts). All sourced code was inspected read-only.

## 2. ADR G15-01 — Offline financial command boundary

**Decision:** V1 remains **online-only POS**. Offline Guest Invoice documents and local (non-posted) POS draft editing are permitted only within their distinct owners' contracts. In an A00-authorized P2 experiment, the client MAY store an encrypted *pending intent*; it MAY NOT create a paid/posted invoice, deduct stock, allocate official invoice numbers, attest provider settlement or show "Sale complete" before authoritative server commit and acknowledgement.

### Proposed state machine (not implemented)

`LOCAL_DRAFT` → `PENDING_LOCAL` → (network/session restored + user review) `SUBMITTING` → `SERVER_CONFIRMED`

Failure branches: `PENDING_LOCAL/SUBMITTING` → `NEEDS_REVIEW` (stale price, stock, auth, policy); `REJECTED` (permanent validation/permission failure); `OUTCOME_UNKNOWN` (timeout after possible commit; replay **same** key or status lookup only). `SERVER_CONFIRMED` requires a real committed invoice identifier/number returned by the server. Never display a provisional `LOCAL-` identifier as official.

**Suggested UI language:** "লোকাল খসড়া — বিক্রি সম্পন্ন হয়নি"; "সার্ভারের অনুমোদনের অপেক্ষায়"; "ফল অনিশ্চিত — একই অনুরোধ যাচাই করুন"; and only after acknowledgement "বিল #… সম্পন্ন" with server receipt. Offline "cash collected" is an unverified operator note, not an accepted invoice payment or provider-settled fund.

### Proposed pending-command envelope

```ts
type PendingPosCommandV1 = {
  schemaVersion: 1;
  localCommandId: string;         // random UUID, device UI identity only
  idempotencyKey: string;         // stable across retries, never regenerate
  intendedShopId: string;        // untrusted routing hint; server validates membership
  intendedBranchId?: string;     // only after G16 is implemented and authorized
  actorHintId: string;           // untrusted, never authentication
  command: 'CREATE_BILL';        // narrow allowlist initially
  createdAt: string;
  expiresAt: string;             // local retention, not valid auth lease
  catalogSnapshotVersion?: string;
  canonicalPayloadVersion: number;
  payload: unknown;              // bounded/sanitized existing checkout request
  payloadSha256: string;         // integrity/dedupe hint, server recomputes
  state: 'PENDING_LOCAL'|'SUBMITTING'|'NEEDS_REVIEW'|'OUTCOME_UNKNOWN'|'SERVER_CONFIRMED'|'REJECTED';
};
```

- **Not a signed auth token.** No session cookie, password, access token or provider secret stored with the payload. Authentication, current active membership, branch entitlement, current subscription, owner-controlled policy and price/tax/stock checks execute again in a **new online** scoped transaction. Server never trusts `actorHintId`, `shopId`, `branchId`, cached total or client clock for authorization.
- Canonical request digest binds `actor + shop + branch + operation + normalized line payload + payment intent`. Keep the existing `idempotency_keys(shop_id,action,idem_key,request_hash,response_json)` unique claim and replay semantics; review existing action-specific hashing before extending. Same key + altered request ⇒ 409 mismatch. Lost ACK/timeout ⇒ retry original payload with **same** key; obtain committed response or explicit unknown/in-progress result. No second invoice, payment, stock event or audit on replay.
- **Sync is supervised**, not blind auto-post after reconnection: show current prices, tax/discount, available stock and any conflicting reserved/delivered quantities, compare to draft, ask operator confirmation for changes. Out-of-stock, disabled product, stale catalog, changed unit conversion, expired subscription, revoked membership, no branch grant, unsupported tax, canceled customer eligibility ⇒ fail closed with actionable review; do not silently reprice, backdate or partially fulfill an ordinary checkout.
- Preserve original issue/collection/refund/handover event dates from the server posting rules. Offline device timestamp is an advisory `draft_created_at`, **not** authoritative financial posting time. Paid/unpaid/partial remains whatever the server actually commits; physical cash notes require separate reconciliation against real cash drawer events.
- Supported first scope is **create bill only**. Offline refunds, voids, stock adjustments, provider verification, collection, physical handover, cash-shift close and inter-branch transfers are excluded until separately proven.
- Local storage: device/user/shop namespace, explicit TTL (proposed default 7 days; require product/privacy approval), limit pending count/bytes, redact crash logs, no analytics on customer PII; logout/account switch/role downgrade locks or clears inaccessible drafts and cancels sending. Android should use Keystore-wrapped encryption with AEAD and a native secure adapter; web IndexedDB cannot be called encrypted/secure without a reviewed key-management and XSS model. Browser mode may remain online-only if that gate fails. The Guest Invoice Maker's unencrypted backup must never be repurposed as a financial queue.
- Threat model: device loss, malicious local edits, rooted Android, clock rollback, stale cookies, multi-device replay, XSS, cross-user profile switch, battery/OS eviction, queue tampering, duplicated retries and server failover/unknown-commit. Encrypt-at-rest protects opportunistic file reads, not a fully compromised device; server validation remains authoritative.
- **No new queue service/Redis/background worker now**. An explicit authenticated sync API/status endpoint may be proposed later only after proving current bill API and idempotency persistence cannot safely cover a needed behavior. Feature flag defaults OFF, no bypass to the existing checkout endpoint.

## 3. ADR G16-01 — Branch is a scoped organizational unit *inside* a shop

**Decision:** Keep `shop_id` as the **sole tenant/RLS boundary**. For shops authorized for multi-branch, introduce `branch_id` as a second **authorization and ledger attribution boundary**, never as a replacement for tenant scoping. Products/customer master may remain shop-wide (with privacy and price-policy review); physical and reserved inventory live **per location**, not as a single globally available `catalog_products.stock_on_hand`. One shop can have many branches and warehouses. Separate shops are separate tenants with no implicit sharing or transfer.

### Proposed relational ERD (all uppercase relations below are **proposed**, not existing SQL)

```mermaid
erDiagram
  SHOPS ||--o{ BRANCHES : owns
  SHOPS ||--o{ MEMBERSHIPS : has
  BRANCHES ||--o{ BRANCH_MEMBERSHIPS : grants
  MEMBERSHIPS ||--o{ BRANCH_MEMBERSHIPS : limited_by
  SHOPS ||--o{ INVENTORY_LOCATIONS : owns
  BRANCHES |o--o{ INVENTORY_LOCATIONS : default_site
  SHOPS ||--o{ CATALOG_PRODUCTS : catalogs
  INVENTORY_LOCATIONS ||--o{ LOCATION_STOCK : holds
  CATALOG_PRODUCTS ||--o{ LOCATION_STOCK : counted_in
  LOCATION_STOCK ||--o{ LOCATION_STOCK_MOVEMENTS : journals
  BRANCHES ||--o{ INVOICES : issued_at
  BRANCHES ||--o{ CASH_SHIFTS : closes_at
  BRANCHES ||--o{ BRANCH_TRANSFERS : dispatches
  BRANCH_TRANSFERS ||--|{ BRANCH_TRANSFER_LINES : contains
  INVENTORY_LOCATIONS ||--o{ BRANCH_TRANSFERS : source_or_destination
```

**Proposed schema contract (subject to A00 naming/migration review):**

1. `branches(shop_id,id,name,active,version,...)`, `UNIQUE(shop_id,id)`; `branch_memberships(shop_id,branch_id,user_id,role,active,revision,...)`, using composite tenant FKs to existing `memberships(shop_id,user_id)` and `branches(shop_id,id)`. Shop OWNER may have all-branch access by server policy; CASHIER only explicitly granted branches, never inferred from selected UI branch. Dynamic grants must be locked/rechecked on each financial transaction.
2. `inventory_locations(shop_id,id,branch_id NULLABLE,kind STORE|WAREHOUSE,active,...)`. The warehouse may not be attached to a storefront but remains within the same tenant. `location_stock(shop_id,location_id,product_id,on_hand_base,reserved_base,revision,...)` with `CHECK (0 <= reserved_base AND reserved_base <= on_hand_base)`, `UNIQUE(shop_id,location_id,product_id)`, composite tenant/location/product FKs and FORCE RLS. Exact quantities/units follow existing `shared/quantity-units` conversion snapshots.
3. Append-only `location_stock_movements` with unique event source ID, before/after, signed delta, actor, branch/location, kind, transaction/reference and reversal link; do not mutate/delete historical movements. Existing `stock_movements` relationship must be mapped to these without duplicate debit. Source/snapshot provenance is explicit.
4. `branch_transfers(shop_id,id,source_location_id,dest_location_id,status,requested_by,approved_by,dispatched_at,received_at,idempotency_key,...)`, `branch_transfer_lines(shop_id,transfer_id,product_id,quantity_base,unit_snapshot,...)`. State: `DRAFT → APPROVED → DISPATCHED → PARTIALLY_RECEIVED/RECEIVED`, or `CANCELLED/RECONCILIATION_REQUIRED`. Transfers stay within one shop. A dispatched movement debits source and records in-transit liability; receipt credits destination, never while goods remain in transit; rejection/damage/short receipt uses explicit adjustment events. No double count. Unique transfer event keys and row locks in canonical location+product order.
5. `branch_id` on new invoice, handover, payment collection, refund, expense and cash-shift **attribution** where relevant. Legacy posted facts must not be silently rewritten: if a pre-branch shop has one unambiguous historical branch, use a versioned mapping/default-branch evidence record. Where provenance is uncertain, mark historical branch = `UNATTRIBUTED`; owner shop-wide totals remain exact. Do not synthesize old sales or transfer history.
6. Every new tenant business table: explicit `shop_id` predicate, composite `(shop_id, id)` keys/FKs, FORCE RLS, app role NOSUPERUSER/NOBYPASSRLS/non-owner, separate migration role. Server authorization checks both active shop membership **and** branch grant, using transaction-local tenant context and current revision/lock. Branch RLS is defense in depth when suitable but not a substitute for server branch checks; no user-selectable arbitrary `SET app.branch_id` trust.
7. Branch-specific sales/stock and cash reports use server-side branch grants and read-only coherent snapshots; OWNER can aggregate all branches. Different event locations/dates: sale issue branch, physical handover/source location, payment collected branch, refund paid branch, transfer in-transit, cash-shift branch. Do not label shop-wide receipts as one location's drawer cash or provider-settled funds.

### Same tenant vs separate tenants — security difference

| Scenario | Same `shop_id`, different `branch_id` | Different `shop_id` (separate merchants) |
|---|---|---|
| Data isolation | Shared shop master data **only when authorized**; additional branch-level grants for inventory, cashier actions and branch reports. OWNER may see shop aggregate. | Tenant RLS + composite FKs block cross-shop joins/writes. Neither shop gets the other's customers, prices, inventory, employees or reports by default. |
| Inventory transfer | Approved, doubly recorded **intra-tenant** transfer; physical transit vs receiving reconciled; no sale income. | **Not** a stock transfer. Requires separately authorized inter-business procurement/sale and accounting documents, independent transactions/identities; explicitly out of scope. |
| Cash reporting | All branches share legal shop but branch drawers are distinct; aggregate owner reports only, payment/expense location attribution. | No consolidated merchant financial reports via shop endpoint. Platform-wide operational control is not automatic merchant data access. |
| Employee rights | Existing shop membership **plus** active per-branch grant. Changing selected branch cannot elevate permissions. | Separate membership for each shop; tenant selector cannot reuse another tenant's grants/session state. |
| Customer privacy | Shared customer directory policy needs owner decision and least privilege for cashiers; optional per-branch visibility later. | No automatic customer-history merge/export between shops; any migration requires explicit legal and user authorization. |

## 4. Inventory and historical migration strategy — proposals, NOT migrations

- **Do not simply add a branch ID to catalog_products and keep global stock debiting.** Determine cutover time and take one consistent, locked/reconciled snapshot of existing `catalog_products.stock_on_hand`, `reserved_pieces`, invoice-line reservations and stock ledger. Establish a single default branch/location for legacy single-site shops and a provable opening balance mapping with source timestamp/checksum, not fictitious PURCHASE/SALE. Any mismatch is a migration blocker; don't manufacture historic stock.
- All new issue/reserve/handover/return/void/adjust operations must debit or credit the **same branch/location** ledger and preserve previously allocated reservations. Current sorted product locks in `src/stock.ts` and `src/order-stock-engine.ts` become sorted `(shop_id,location_id,product_id)` locks with a consistent invoice→line→location/product order documented and tested; prevent double-stock movements during transitional dual-read.
- Use additive, forward-only migrations with checked constraints and batched VALIDATE/backfill as needed. No historical SQL edits. Reconcile canonical 001–055, candidate 056–059 and **actual live schema_migrations** before assigning the first P2 number. Test fresh PG18 and isolated production-backup restore; checksum, migration rerun, lock duration, role grants, new table manifest, RLS and DB+media paired restore. No DDL in this phase.
- Rollout should be staged and reversible by **feature flag**, not destructive down-migration. Existing single-branch shops maintain exact old receipt/report behavior before branch posting routes are authorized. Disable/hold transfer posting if reconciliation or restore fails.

## 5. Dependency graph and implementation backlog (A00 P2 proposal)

| Stage | Work package | Owner/dependencies | Evidence required to proceed |
|---|---|---|---|
| D0 NOW | Docs-only ADR, ERD, risk register, implementation boundaries; A00 decision | Agent 14 | Source-backed document reviewed, no runtime/SQL changes. |
| B1 | Branch identity, grants, shop/default branch and safe read-only UI | Agent 14 after A00 + Auth/Staff owner | Composite FK/RLS/role adversarial QA; revoked cashier cannot access another branch; single-branch parity. |
| B2 | Location-stock journal and safe reconciliation of legacy balances/reservations | Agent 14 + Agent 05 Inventory + Agent 06 Orders | Real PG18 migrations, no negative/reserved drift, historical stock/returns parity, lock/deadlock tests, restore. |
| B3 | Branch-annotated billing, collections, cash shifts, expense, reporting | A00 financial coordinator + Agent 06/08 domain owners | Replayed payment/return/void, branch attribution and coherent owner reports; own-today cashier restrictions; exact money. |
| B4 | Warehouse transfer workflow + receiving discrepancy/cancellation | Agent 14 + Inventory owner | Dispatch/in-transit/receive/cancel journal totals, same-shop only, partial receive and double-submit tests. |
| O1 | Privacy/security proof for offline drafts/command store and reconnection UX | Agent 14 + Agent 03/10 review (not editing their modules) | Threat model, Android device encryption/Keystore, web browser risk decision, device loss/restart/logout and privacy acceptance. |
| O2 | Optional narrow pending CREATE_BILL command + reconciliation UI | A00-authorized Agent 14; reuse existing checkout API | Same-key replay, unknown-commit recovery, price/stock/role conflicts, no false success, cross-device isolation, rollback. |
| O3 | Optional offline POS pilot (never silently activated) | A00 + merchant pilot | Actual device/network fault-injection, cashier UAT, recovery/privacy/cost capacity; owner GO for release. |

**Scheduling:** B1/B2 must precede branch-specific offline posting; O1 threat-model work can proceed independently. Agent 06's hold-cart persistence is a separate feature; Agent 03's Guest draft stays separate. Different implementation agents own their modules, but A00 integrates exact SHAs and tests. No automatic merge, production deploy or APK release from this document.

## 6. Required test matrix (all FUTURE / NOT EXECUTED in docs phase)

| Area | Adversarial acceptance |
|---|---|
| Offline identity | Logout, role revoke, invited cashier disabled, subscription expiry, different user/shop/branch on same phone; pending payload cannot post with old authority. |
| Offline replay | 1/10/100 repeated same-key requests, two devices racing, same key altered payload, HTTP timeout after COMMIT, 500 before/after COMMIT, reconnect flapping; exactly one set of invoice/payment/stock/audit effects. |
| Offline conflict | Price/discount/tax changed, SKU disabled, unit conversion changed, last unit sold elsewhere, reserved stock, unexpected return; explicit NEEDS_REVIEW not silent success. |
| Offline privacy | Android app restart/OS kill/device loss, local data eviction, Keystore invalidation, backup import, account switch, wrong device, browser XSS risk, logs/analytics PII audit. |
| Offline financial UI | No invoice number/PAID/POSTED/stock-deducted/provider VERIFIED or success receipt while pending; unknown outcome does not enable second bill. |
| Branch tenant boundary | Same user in two shops; foreign branch/shop IDs; composite-FK cross-link attempts; app role RLS probes; platform admin has no merchant data grant by default. |
| Branch permission | Cashier moved/revoked during checkout, branch switching during fetch/checkout, owner all-branch totals but cashier only authorized own-today branch. |
| Branch stock | Two cashiers same location last unit, two locations same SKU, concurrent reserve/handover/return/void, in-transit transfers, reorder, damage/partial receive, negative stock block. |
| Financial integrity | Branch-specific event dates for invoice, collection, refund and cash payouts; provider settlement not inferred; exact shop aggregate equals sum of approved branch/unattributed figures. |
| Migration / restore | Fresh PG18 + restored production backup, legacy single-branch pre/post parity, migration checksum/rerun, FORCE RLS/grants, nonempty DB+media backup restore, no historical backfill fabrication. |
| Performance | Representative branch×SKU movement volume, query plans/index growth, p95 checkout/transfer/report, lock/pool limits, offline command volume/TTL cleanup. |
| Client compatibility | Web 320/390/1024/1366, shared Android Capacitor shell, old app vs new API version, offline/reconnect UI and print only after committed server acknowledgement. |

For each future suite record exact code SHA, commands, PASS/FAIL/SKIP count, environment, synthetic fixtures and known gaps. Tests and physical/production acceptance cannot be inferred from design review.

## 7. Risk register and mitigations

| ID | Severity | Risk / failure mode | Gate / mitigation |
|---|---|---|---|
| R01 | CRITICAL | Offline UI pretends a paid sale or official invoice exists. | Explicit uncommitted states; success only on committed server ack; no offline receipt/stock/payment verified label. |
| R02 | CRITICAL | Duplicate replay produces two financial effects after uncertain timeout. | Durable same-key exact-payload replay, response/status retrieval, atomic transaction; fault injection. |
| R03 | CRITICAL | Revoked membership/subscription/branch authorization used from stale device cache. | Reauthorize and lock mutable evidence in online transaction; reject/stale review. |
| R04 | CRITICAL | Shared tenant RLS bypass via client branch/shop selector. | Explicit shop predicates, FORCE RLS and composite FKs, branch grant checks, app-role adversarial tests. |
| R05 | HIGH | Stock/reservation double debit when migrating shop-wide to location-wide inventory. | Historical opening evidence, one canonical ledger at a time, reconciliation and pilot cutover. |
| R06 | HIGH | Transfer goods counted at both origin and destination or lost in transit. | Two-step dispatch/receive plus in-transit account, immutable ledger and reconciliation exceptions. |
| R07 | HIGH | Device PII exposure, IndexedDB/XSS, stolen phone or local backup mistaken as encrypted. | Data minimization, Android Keystore AEAD, browser threat review, retention/wipe/export policy, security testing. |
| R08 | HIGH | Old invoices/payment event mapped to the wrong branch or cash drawer. | Keep immutable originals; default branch mapping only when provenance clear; otherwise UNATTRIBUTED. |
| R09 | HIGH | Lock-order inversion / latency / deadlock with multistore rows. | Canonical ordering, bounded waits, transaction retry policy, representative load test. |
| R10 | HIGH | Uncoordinated schema numbers collide with Dealer/Consent migrations. | A00 ledger arbitration, forward-only checksum-locked migration; restored-copy rehearsal. |
| R11 | MEDIUM | Business assumes manual mobile/bank entry equals PSP settlement. | Keep "recorded" vs "provider verified" labels; Agent 08 owns provider evidence. |
| R12 | MEDIUM | Web and Android diverge, or offlined draft is exposed across accounts. | Reuse React logic and native adapters, shared tests, logout/shop-switch clearing, version compatibility gate. |
| R13 | HIGH | Branch feature enlarges restore time and DB backup size beyond current recovery limits. | A00 Agent 13 RPO/RTO, paired media/database restore and capacity signoff before launch. |

## 8. Release cost, operational impact and GO prerequisites

**Cost classes are planning estimates, not measured prices:** B1 = medium (grants, legacy mapping, UI); B2/B3 = high (financial/stock schema and concurrent transactional refactor); B4 = medium-high (transfer journal and physical merchant UAT); O1/O2 = high (secure storage, reconciliation UX, fault-injection and Android hardware QA). PostgreSQL indexes, branch×SKU rows, audit/history, longer R2 backup/restore, Android storage support and customer support cases increase disk, CPU/locks, backup/recovery time and release/QA cost. No Redis, new DB, microservice, hosted CI or dedicated queue is justified by current evidence. Before committing funding, benchmark expected branch/site/SKU volumes and document staffing/test-device budgets.

**Implementation GO only when ALL are true:**
1. A00 signs the precise P2 scope, ownership map and one-shop-vs-many-tenant product policy. G15/G16 remain OFF by default until then.
2. Latest main, migration manifest and **live** applied ledger reconciled; forward migration number reserved without collision; restored-copy and rollback-by-flag plan accepted.
3. Security approves actor/branch grant model, composite FKs and FORCE RLS; tenant/branch attacks and session switching pass.
4. Finance/Inventory/Order owners sign off on exact money, cash-event attribution, stock reservation, handover, return, void, and transfer accounting; no fake provider/payment success.
5. Offline privacy/security threat model and data retention accepted, including explicit web limitation and Android Keystore adapter acceptance. Pending financial command schema/API reviewed before implementation.
6. Local native PG18 integration, full checkout/stock/refund/finance regression, Chromium and Android emulator + **real-device** fault/reconnect UAT pass on exact combined SHA.
7. Capacity/lock budgets, migration rollout duration, production encrypted DB+private-media **independent restored-copy** checks, RPO/RTO and rollback/failback runbook certified with A00/Agent 13.
8. Explicit A00 merge/release approval; no docs-only deployment, no silent feature enablement, no production mutation before these gates.

**Agent 14 handoff:** Architecture decision **PROPOSED / P2 HOLD**. Source baseline `959e8d9b8684f6aa6c06a78d0ece0467b1d3115a`. Changed behavior: **none**. Changed code/schema: **none**. Affected findings: F2/F3/F4/F5/F6/F7/F8/F9 impact reviewed as future work, none closed. Local tests/DB/browser/device: **SKIP — docs-only source audit, no local workspace QA or production access used**. Recovery/migration: **no change**. GitHub task branch may be handed to A00 for review; no automatic main integration or deployment.
