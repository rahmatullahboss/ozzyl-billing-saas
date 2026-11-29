# A00 — foreign authenticated owner + relocated original carton negative tests

**Date:** 2026-11-29. **Base Main:** `dbbd47644d37e1aeff65651f371303da44a8880d`.
**Source branch:** `task/a00-billing-pg232-foreign-owner-original-negative-20261129`.
Scope: QA-only extension of the original source-owned fixture `scripts/agent-a-sealed-sales-pg18-qa.ts`; no runtime, SQL, checksum, manifest or Production change.

## Independent A2 observation driving this correction

A2's separate read-only review of previous A00 branch `c7941e4c` returned **HOLD** because a cross-shop HTTP 403 under the source owner's session does not itself exercise an authenticated foreign merchant with original-event forgery. A2 also confirmed that the earlier six malformed sealed/loose full-return 4xx assertions genuinely check untouched seven original ledger row counts.

## Additional original authenticated Fastify / PG18 assertions

1. Seed a distinct second synthetic owner, its own session cookie, authorized second shop and branch, genuine quarantine location and ACTIVE synthetic G16 authority inside a network-isolated disposable PG18. Retain a genuine original RETURNED event for a serial owned by the **first** shop.
2. Source owner's cookie targeting foreign shop still denied HTTP 403. **Foreign owner's own valid cookie** targeting its own location but referencing first shop's genuine serial and original event is rejected by the effective SQL/API chain with **HTTP 409** and exact `G16_SERIAL_NONSTOCK_UNIT_INVALID` error. This is a tenant-scoped writer input denial, not merely foreign-shop membership rejection.
3. Before/after both shops' original `electronics_serial_events`, `stock_movements`, `cogs_stock_events`, `refund_records`, `idempotency_keys` counts remain identical, as do source product/location physical facts. No fake refund, stock or serial event persisted.
4. After a genuine sealed carton transfer to another branch, attempt original `/bills` posting of the **same carton** at the stale source location. Require HTTP 409, and identical `invoices`, `invoice_payments`, `stock_movements`, `cogs_stock_events`, `electronics_serial_events`, `location_stock_events` counts and original source/destination/transit balances. Actual destination sale/refund, correct physical receipt and reverse transit subsequently must still succeed.

## Actual executed tests

```sh
NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs nonstock-disposal
NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs sealed-transfer
```

Both exit **0**, approximately **35s** and **28s** respectively. Receipts:

- `A00_G16_232_AUTHENTICATED_NONSTOCK_DISPOSAL_PASS` (original 14 cases, including new original event denial).
- `A3_232_NONSTOCK_DISPOSAL_ORIGINAL_AUTHENTICATED_PASS`.
- `A00_G16_232_AUTHENTICATED_SEALED_TRANSFER_PASS` (original 3 cases).
- `A3_232_SEALED_TRANSFER_ORIGINAL_AUTHENTICATED_PASS`.
- `AGENT6_G16_230_DISPOSABLE_CLEANUP PASS` in both disposable runs.

**Counting:** Added negative assertions within existing original test cases; do not count new suite cases. Existing Main and SQL do not change. This test's `ACTIVE` is explicitly synthetic QA state; it does **not** certify or activate G16 live location ledger.

## Remaining admission boundaries

Genuinely malformed/detached old pack membership, direct deferred same-XID mixed-partial corruption, uncertain original GRN acquisition cost in legacy Production rows, cross-path concurrent refunds and postcommit recovery are **not proven** by these additional tests. Independent A2 must review and execute its own critical tests. A6 12-area release certification and Android/merchant hardware/signing are still mandatory. No Production migration/deployment, no real customer settlement or stock write.
