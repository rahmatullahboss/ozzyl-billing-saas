# Agent 14 — Independent source review, A00 decision record and P2 gates (G15/G16)

**Date:** 2026-11-11 · **Scope:** docs-only; no checkout, UI, Android, schema or production change.
**Initial design baseline:** `main@959e8d9b8684f6aa6c06a78d0ece0467b1d3115a`
**Follow-up source inspection:** `main@6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df` (latest main seen during review).
**Architecture source:** [G15/G16 ADR](G15-G16-FUTURE-OFFLINE-MULTIBRANCH-ADR-20261111-BN.md).
**Decision:** **HOLD P2 implementation.** No migration/version number is reserved. A00 final integration authority.

## 1. Independent review: exact existing code versus desired P2 behavior

| Evidence source | Observed source contract | Gap for P2 | Required owner |
|---|---|---|---|
| [`web/main.tsx`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df/web/main.tsx) (`submit`, `inFlight`, `heldSales`) | `inFlight` stores random idempotency key/body in React ref; `heldSales` is memory-scoped. On ACK client marks `committedBill`; on ordinary failure it preserves same key within that session. | Browser tab/app process loss drops pending-command identity; a timeout-after-COMMIT must not create a second sale. Persistent draft/hold is **Agent 06 ownership**, not Agent 14. Offline command envelope must be isolated from a non-financial held cart. | A00 + Agent 06 + Agent 14 |
| [`src/app.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df/src/app.ts) (`POST /api/shops/:shopId/bills`) | Actor-scoped action `post_bill_\${actor.id}`; hash of computed lines/payment/discount/tax/customer; `idempotency_keys` stored with response in same transaction as invoice, payment, cash event, stock and audit. | **Do not change existing idempotency hash/action names blindly.** Future branch field, payload version and server quote need explicit backward-compatible canonical-request versioning. Retry must reuse exact key/body; identical request may need read-only resolution after session expiry. | A00 finance owner + Agent 14 |
| Same `src/app.ts` | `requireShop` and `requireActive` run before idempotency replay. Inside scoped Tx shop is locked `FOR SHARE`, membership row is checked for `active` but the shown `SELECT` does **not** lock the membership row. | Add a **design requirement** for consistent current membership/branch-grant locking and revoked-user/unknown-outcome read-only resolution. Do not claim a current exploitable race without dedicated concurrent tests. | A00 Security + Agent 14 |
| Same `src/app.ts` and `web/main.tsx` | Standard bill accepts cashier-entered `unitPriceMinor` and computes financial totals on server; bargaining/discount is a product requirement. | "Catalog price changed" is **not always a rejection**: distinguish owner-permitted manual selling price from a catalog quote/price policy change. Require operator re-review without silently replacing a legitimate negotiated price. | A00 Billing/price owner |
| [`src/stock.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df/src/stock.ts), [`src/order-stock-engine.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df/src/order-stock-engine.ts) | One product row is locked by `(shop_id, product_id)`; `catalog_products.stock_on_hand/reserved_pieces` are shop-level; deferred delivery/returns operate using original invoice lines/handovers. | True branch-level stock requires location-keyed balances **and** reservation/handover lineage, not just `branch_id` on invoice or product. No dual stock deduction during cutover. | Agent 05 Inventory + Agent 06 Orders + Agent 14 |
| [`sql/023_order_delivery_credit.sql`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df/sql/023_order_delivery_credit.sql) | `invoice_lines.reserved_pieces`, `invoice_handovers`, `invoice_handover_lines`, immutable handover movement identity. | Reservations must be traceable to source location and original branch. Split/partial handover cannot allocate the same reserved units twice across branches. | Agent 06 |
| [`sql/036_cashier_drawer_shifts.sql`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df/sql/036_cashier_drawer_shifts.sql), [`src/retail/cash-shift-routes.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df/src/retail/cash-shift-routes.ts) | One open shift per `shop_id,cashier_user_id`; closed shifts are immutable and drawer source events require OPEN shift. | In G16 choose whether a cashier may have concurrent branch shifts (proposal: **one active physical drawer/branch per cashier** by default), update relevant unique keys and event attribution **only via forward migration**; never rewrite closed shift facts. | Agent 08 Finance + Agent 14 |
| [`src/db.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df/src/db.ts), [`src/auth.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df/src/auth.ts) | Single PostgreSQL with transaction-local `app.shop_id`, shop membership OWNER/CASHIER. | Branch access must be *additional* to authenticated shop membership; never let a client-supplied branch change tenant context or expand a cashier's report access. | A00 Security |
| [`src/migration-manifest.ts`](https://github.com/rahmatullahboss/ozzyl-billing-saas/blob/6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df/src/migration-manifest.ts) | Canonical audited manifest reaches `055_cogs_evidence_sidecar.sql`; parallel Dealer/Consent 056–059 lineage needs A00 reconciliation. | NO automatic assumption that 060 is free; consult actual live migration ledger and all candidate branch reservations before planning SQL. | A00 + Agent 13 |

**Source-diff note:** between previous `959e8d9b` and reviewed `6755a5f5`, the GitHub comparison contains localization/UI files, including `web/main.tsx`; refreshed source above was inspected rather than copying the old excerpt. This is **not** a claim that the updated main is in production.

## 2. P0 design blockers to resolve before writing any P2 runtime code

**B01 Unknown-commit / expired-session recovery:** Existing idempotency replay is actor scoped. If the original POST committed but the response vanished, a now-expired session may not be able to replay or read the receipt. Specify a narrowly authorized status/reconciliation pathway exposing only permitted actor/owner data, with stable `shop,actor,action,key,request hash` linkage, no financial mutation and no enumeration. If original action is rejected due revocation, do not interpret rejection as proof it never committed.

**B02 Offline manual price policy:** Original price entry is legitimate, so stale catalog list cannot by itself silently rewrite prices or categorically reject the sale. Define owner policy for discount authority, current product active state, quote/review and tax revision; server still recomputes the exact invoice from approved input. Client snapshot is advisory, not price authority.

**B03 No POS side effects from Guest Maker:** No aliasing `LOCAL-` number, guest JSON import or Guest IndexedDB records into `invoices`, `stock_movements`, cash-shift, payments or official receipts. A separate explicit import/preview feature requires future authorization and normal online POS posting.

**B04 Stock ownership at cutover:** Need reconciled shop inventory snapshot plus per-original-invoice reservation/handovers and return origin; define a deterministic default source location for verified legacy rows. If origin cannot be known, retain `UNATTRIBUTED` history and block reallocating reserved stock until reviewed.

**B05 Branch permissions & revocation:** Multi-branch grants need locked/rechecked active membership and branch revision inside transaction. Test concurrent revoke/transfer/checkout and check consistent lock order. A Global/Platform admin must not inherit merchants' financial data through branch membership.

**B06 Drawer attribution:** Cash shift is not a bank ledger or provider reconciliation. Multiple branches require immutable event-origin branch and authorized drawer. A payment received for an older branch-issued invoice may be collected in a different branch; report each event in its actual branch and on its actual date.

**B07 Transfer lifecycle & nonnegative stock:** Source debit at dispatched time, in-transit quantity, destination credit only on receive; partial receiving, return-to-origin, damaged/lost, cancel before/after dispatch, and owner-approved reconciliation must be distinct immutable event paths. Transfer never creates merchant sale/payment.

**B08 Restore + upgrade:** Record forward-only schema, existing manifest plus candidate collisions, least-privilege app-role checks, FORCE RLS, legacy migration rehearsal, paired R2 PostgreSQL/media restore, p95 lock/pool/time budget and approved disable/failback mechanism. No destructive down migration after postings.

## 3. Specific A00 decisions required

| Decision | Safe default until approved | Possible GO scope |
|---|---|---|
| First P2 feature | Both flags OFF | **G16 B1 read-only branch identity + grants** before ledger changes |
| Branch numbering | Preserve shop-level invoice sequence | Separate prefix/sequence only with legal/receipt/audit decision and migration policy |
| Cashier branches | One currently selected, authorized branch; no data leakage | Explicit grants/revocation and location-locked mutation checks |
| Stock cutover | Single canonical shop ledger | Verified location opening evidence; no unreviewed dual write |
| Offline clients | Online-only POS; Guest document local-only | Android Keystore-encrypted **pending intent**, manually reviewed sync; browser financial storage remains OFF pending XSS/key threat-model signoff |
| Offline action types | None | First pilot: ordinary `CREATE_BILL` intent only; no returns, refunds, handovers, stock transfer or provider verification |
| Offline post | NEVER while disconnected | Exactly-once *effect* after server validation, using existing idempotency |
| Warehouse accounting | No multi-location state | Two-phase dispatch/receipt with immutable in-transit evidence |
| Migration version | No reservation | Only after live ledger + A00 candidate lineages reconcile |

## 4. Stage-specific acceptance and cost/release burden

| Slice | Relative engineering/review burden | Testing/operational impact | Gate |
|---|---|---|---|
| B1 Branch grants, read-only/default branch | Medium | PG composite FK/RLS + user/branch switch/browser access, existing single-shop parity | A00 auth/security review |
| B2 Inventory location model & legacy evidence | Very high | PG cutover/restored-copy, locks, reservations, return/void/handover, large SKU scale | Agent 05/06 signed invariants |
| B3 Branch financial attribution | Very high | Cross-date cash shift, collections/refunds, global report equals branch+UNATTRIBUTED sum, immutable closed shifts | Agent 08 & A00 finance |
| B4 Transfers | High | Two-phase idempotency, in-transit accounting, partial receive/damage/concurrency | Inventory physical UAT |
| O1 Offline privacy review | Medium-high | Android key loss/restore, XSS, logout, account switch, storage exhaustion | Privacy/security GO |
| O2 Offline command pilot | Very high | Double-submit, lost ACK, concurrent revoke, network chaos, stale quotes, refund forbidden, signed Android old/new API compatibility | A00 release + pilot GO |

No monetary budget or delivery duration has been measured. Additional inventory rows grow by `locations × active tracked SKUs`; append-only movement/audit and pending-device state add retention, index and backup-load costs. Measure data volume, restore time, p95 checkout/transfer/report and error rate before committing a paid rollout. Existing Docker/PostgreSQL/R2 topology remains; no Redis, separate DB, queue broker or new backend.

## 5. Handoff checklist to A00

- [x] Source-backed review of online checkout, RLS, stock/reservation, cash and manifest.
- [x] Boundary separated: task-branch Guest draft vs main online financial posting.
- [x] Architecture ADR, proposed ERD, risk register, stage plan and future test matrix prepared.
- [x] Explicit P2 blockers, cross-agent ownership and safe defaults documented.
- [ ] A00 reviews and decides on B1/O1 GO or continued HOLD.
- [ ] A00 verifies newest `main`, GitHub candidate branches and live applied migrations.
- [ ] A00 reserves any future migration filename after collision checks.
- [ ] Future authorized implementation passes exact combined-SHA native PG18, Chromium, Android/reconnect, independent production restore and privacy gates.
- [ ] Future A00 signs non-force integration and separate release decision.

**Validation status:** Review/Markdown structure, source-file links and GitHub diff inspection only. **Native PostgreSQL: NOT RUN; browser: NOT RUN; Android: NOT RUN; runtime/live deployment: NONE.** This is not an implementation certification or a request to activate offline/multi-branch features.
