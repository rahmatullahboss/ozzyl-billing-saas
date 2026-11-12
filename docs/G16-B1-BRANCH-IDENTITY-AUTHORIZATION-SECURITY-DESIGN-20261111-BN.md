# Agent 14 — G16 B1: Branch identity, authorization and tenant-boundary design

**Date:** 2026-11-11 · **Status:** **P2 DESIGN / NO-GO runtime** · **Branch:** `task/g15-g16-architecture-design-20261111`
**Main code inspected:** `6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df` · **Owner:** Agent 14 (design), **A00 sole integration/release authority**.

Read with [G15/G16 ADR](G15-G16-FUTURE-OFFLINE-MULTIBRANCH-ADR-20261111-BN.md), [independent review](G15-G16-A00-INDEPENDENT-REVIEW-AND-P2-GATES-20261111-BN.md), [mandatory guardrails](50-ENGINEERING-GUARDRAILS-BN.md) and [current DB tenancy](03-DATABASE-TENANCY.md). This is NOT runnable SQL, a migration, a production readiness certificate or permission to change code.

## 1. Baseline verified in current source

- `src/auth.ts`: `shopActor(request,shopId)` resolves verified session and active `memberships(shop_id,user_id)`; shop role only `OWNER | CASHIER` and subscription. No branch membership in this source.
- `src/db.ts`: each `scopedTx(shopId)` starts a DB transaction then sets transaction-local `app.shop_id`. App role must remain RLS-bound and least privileged.
- `src/app.ts`: `POST /api/shops/:shopId/bills` has shop membership/subscription check, actor-scoped idempotency, shop-level invoice sequence, invoice/stock/payment/audit transaction. A future branch check must happen **inside** that transaction, not via a frontend-only selector.
- `src/order-stock-engine.ts`: physical/reserved stock now lives on shop's `catalog_products`; B1 must not change it. No branch sale, branch stock ledger or warehouse transfer is authorized by this design.
- `sql/036_cashier_drawer_shifts.sql`: one OPEN shift per `shop_id,cashier_user_id`; future per-branch drawer design is B3, not B1.
- `src/migration-manifest.ts` lists up to `055`; other 056–059 candidates require A00/live-ledger coordination before a new version. No B1 schema number reserved.

## 2. Decision B1-ADR-01: branch does not create a second tenant

An authenticated `shop_id` remains the data/RLS boundary; a branch is an organizational/authorization sub-scope **within that shop**. Branch identity never authorizes cross-tenant reads. A cashier's selected branch is **input requiring authorization**, not a claim of privilege. OWNER may administer all its own shop branches through existing shop membership, but cannot read another tenant. Existing unbranched merchants retain current behavior with flag OFF.

### Proposed logical relations (schema design only)

```mermaid
erDiagram
  SHOPS ||--o{ BRANCHES : "owns"
  SHOPS ||--o{ MEMBERSHIPS : "grants merchant role"
  MEMBERSHIPS ||--o{ BRANCH_GRANTS : "limits cashier"
  BRANCHES ||--o{ BRANCH_GRANTS : "authorized at"
  BRANCHES ||--o{ BRANCH_ACCESS_EVENTS : "audited changes"
```

| Relation | Proposed columns / constraints | Guard |
|---|---|---|
| `branches` | `id UUID PK`; `shop_id UUID NOT NULL`; `code`, `name`, `active`, `revision BIGINT`, `created_at`; unique `(shop_id,id)`, `(shop_id,code)`. Check code length/normalization and revision monotonicity. | FORCE RLS scoped `shop_id`; shop OWNER-only create/disable/edit. |
| `branch_grants` | `shop_id`, `branch_id`, `user_id`, `active`, `revision`, `granted_by`, `revoked_at`; unique `(shop_id,branch_id,user_id)`; composite FKs to `branches(shop_id,id)`, `memberships(shop_id,user_id)`. | Additional branch authorization, **never** upgrades shop CASHIER to OWNER. Do not support global implicit grants to cashiers. |
| `branch_access_events` | `shop_id`, `branch_id`, `user_id`, `actor_user_id`, action, before/after revision, effective timestamp, unique immutable event ID. | Append-only audit, tenant RLS, do not log customer PII, sessions or credentials. |

**Constraint nuance:** existing `memberships` already has primary key `(shop_id,user_id)`. A proposed branch grant referencing the composite existing membership can be implemented without creating a second identity store. Revoking the shop membership must render **all** its branch grants unusable immediately; stale branch grant records must not override this. Branch code is scoped to shop, not globally unique. Branch ID is opaque; neither code nor user-selected slug is a trust boundary.

**Permission model (proposed):**

| Actor/current state | Read own branch inventory/report | Post sale | Edit branch/grants | Whole shop totals |
|---|---|---|---|---|
| Active OWNER at same `shop_id` | All its branches after current membership checks | Allowed by existing shop policy / later branch posting gate | Yes, owner-controlled | Yes, owner-only |
| Active CASHIER + active grant at selected branch | Only endpoints allowed by current cashier data policy; **not** branch financial summary by default | Later P2 only after branch-aware server gate | No | No |
| Active CASHIER without branch grant | No branch-specific data | No | No | No |
| Disabled/revoked user or expired write subscription | No new privileged writes; prior own-history access remains subject to existing policy | No | No | No |
| Platform admin without merchant membership | No tenant financial access by virtue of platform role | No | No merchant grant | No |
| User with memberships in two shops | Permissions evaluated independently for each shop | Only current active shop and authorized branch | Per-shop OWNER only | No cross-tenant aggregate |

No new `BRANCH_MANAGER` role in B1; adding role hierarchy requires a separately approved security matrix.

## 3. API boundaries (future proposals; no route implemented)

B1 may begin as **read-only**:
- `GET /api/shops/:shopId/branches`: active OWNER sees shop list; CASHIER receives only currently granted branches. Sensitive branch configuration filtered by role.
- `GET /api/shops/:shopId/branches/:branchId/access`: returns minimal self access (allowed branch, role-effective capabilities, branch revision); no other employee list for cashier.
- Future OWNER-only create/disable/grant/revoke endpoints are B1 write sub-slice and are **NOT** implied GO from a read-only B1 approval. All writes audit branch revision and check shop owner in the same transaction.
- Any future `POST /.../bills` with `branchId` must be introduced by A00 as backward-compatible, versioned contract. For flag-OFF shops reject unsolicited branch-specific mutation or ignore the field only under an explicit version policy; never route silently to arbitrary branch.
- Branch selection and query filters must be explicit in **every** branch-specific repository query, in addition to `shop_id` RLS and server checks. Do not accept `app.branch_id` set by client or assume frontend row hiding is authorization.

### Required in-transaction authorization order

1. Resolve HTTP session and actor; establish allowed shop membership. Validate UUIDs and API shape before opening transaction.
2. In `scopedTx(shopId)`, lock/recheck current shop subscription and active membership; for any **branch mutation**, lock active `branches(shop_id,id)` and actor's grant/revision in a documented global order. Choose consistent lock modes and prove concurrent revoke behavior with native PG tests.
3. Assert shop role permissions (CASHIER may never gain OWNER permission from branch grant). For an OWNER, validate shop identity; owner-wide branch rights still require target branch to belong to that shop.
4. Validate feature flag, branch ACTIVE state and allowed resource relation (branch/location), then execute the existing domain service. Later B2/B3 location locks will extend **after** authorization.
5. Persist authorization audit where necessary in the **same transaction** as financial posting; commit before success. Abort on membership/grant changes or ownership mismatch.

**Important:** read-only branch discovery need not lock financial rows, but it still requires server membership verification and tenant isolation; mutation and revocation races require consistent locking. A revoked actor must never be able to post with a cached branch grant. Client token/session carries no durable offline authorization.

## 4. Legacy and forward compatibility gates

- **B1 cannot claim branch stock.** If a single existing shop is given a default branch in a future migration, it is an organizational label only until B2 invents/validates a location ledger.
- Owner must choose whether every shop gets a default branch as part of B1 or only shops opting in; both must preserve existing invoice numbers, receipt, cashier own-today and report semantics. **Recommended safer pilot:** opt-in shop with one default branch; unopted shops remain untouched.
- No inferred historical `branch_id` on old invoice/customer/payment rows; branch attribution belongs to B3 and needs evidence. Customer directory stays shop scoped, but cashier exposure requires privacy review.
- `UNIQUE(shop_id, branch_id, user_id)` grants and composite FKs prevent cross-shop references. FORCE RLS on new business tables with app role checks remains mandatory, but branch grants require additional server policy because existing tenant RLS only isolates shops.
- Branch deactivation must block new postings but retain historical references and audit; cannot cascade-delete original invoices/stock/shift events.
- A00/Agent 13 must reconcile source SQL 001–055 + 056–059 active candidates + actual production ledger before reserving any forward migration.
- B1 migration testing must cover both fresh disposable PG18 and isolated encrypted production-backup restored-copy. Source proposal uses neither now.

## 5. Acceptance matrix and exact negative cases (all FUTURE; NOT RUN)

| ID | Test | Expected |
|---|---|---|
| B1-01 | OWNER in shop A creates branch under shop B ID | 403/404, no row, no audit mutation |
| B1-02 | CASHIER with branch A grant calls branch B read/post | 403/404, no sensitive response or invoice |
| B1-03 | CASHIER grant from shop A submitted with shop B context | composite FK/server denial |
| B1-04 | Account-switch A → B in same browser/Android shell | branch selector and cache reset; no A data exposed |
| B1-05 | Revoke shop membership while branch grant remains active | branch grant ineffective; no financial posting |
| B1-06 | Concurrent branch grant revoke vs checkout lock | serialized authorization: revoked after commit or checkout rejected; never post after effective revoke ordering |
| B1-07 | Concurrent subscription expiry/disable or branch deactivation | no new posted invoice after effective denial |
| B1-08 | Platform admin without merchant membership reads branch revenue | denied, no platform bypass |
| B1-09 | OWNER all-branch report vs CASHIER own-today | no owner-only amount exposed in cashier API |
| B1-10 | Unopted single-shop V1 parity | existing checkout, receipts, reports and auth unchanged |
| B1-11 | Fresh and restored-copy migrations + idempotent rerun | checksums intact, composite FKs, FORCE RLS, app grants pass; no irreversible data rewrite |
| B1-12 | Branch disable with history and open order references | history remains readable to authorized actors; no cascaded loss |

**Required evidence:** commands, QA database, exact combined SHA, test counts, restore fingerprints, p95 impact and explicit SKIP reasons. No "PASS" from documentation inspection.

## 6. Agent ownership and A00 decision checklist

- **Agent 14:** B1 design; later code only with explicit P2 GO; owns no shared `src/app.ts`, `src/auth.ts`, `web/main.tsx`, or migration manifest without A00 coordination.
- **A00/Auth/Dealer Security owners:** shared identity and membership authorization, migrations and feature flag release; code integration is sequential.
- **Agent 05:** location inventory B2; **Agent 06:** orders/hold cart/handovers; **Agent 08:** cash and settlement reporting B3; **Agent 13:** schema/recovery; **Agent 10:** Android branch-selection compatibility.
- **A00 decisions:** (a) opt-in/default branch policy; (b) owner-wide branch grant contract; (c) cashier self-access endpoint policy; (d) first B1 read-only vs write permission; (e) no new branch role; (f) migration namespace/restore; (g) no B2 stock semantics until reconciliation.
- **Status:** proposal reviewed against source, **not implemented; not deployed**.
