# A00 — direct PostgreSQL SECURITY DEFINER cross-tenant original-event forgery denial

**Date:** 2026-11-29. **Base Main:** `ae658a9099a4d7ff3f4454f7d139b160b59f26ef`.
**Branch:** `task/a00-pg232-direct-sql-cross-tenant-original-20261129`.
**Scope:** QA-only modification to existing source-owned original authenticated `scripts/agent-a-sealed-sales-pg18-qa.ts` and this handoff. Application, 87 registered SQL, pinned 145 proposed SQL, migration manifest and Production unchanged.

## Original event and actor authority

Inside the existing original damaged sealed-box customer tracked return fixture, create a second **genuine independent synthetic merchant** with its own owner, signed session row and SHA-256 session token, shop, active membership, branch, quarantine location and QA-only G16 ACTIVE epoch 1. The first shop has a real original RETURNED serial event and corresponding damaged partial return.

Existing Fastify checks:
- Source owner trying the foreign shop endpoint: HTTP 403.
- Foreign owner using a real foreign session on its own quarantine endpoint with the first shop's original event/unit: HTTP 409, `G16_SERIAL_NONSTOCK_UNIT_INVALID`.

**New, directly executable SQL-level attack:** use the real `ozzyl_app` PostgreSQL login, a PostgreSQL transaction with `app.shop_id` set to the **second shop**, SHA-256 of the **second owner's valid session**, and invoke effective PostgreSQL 18 SECURITY DEFINER writer `public.g16_serial_nonstock_disposition(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text,text,boolean)` with second-shop principal, epoch and quarantine but first-shop genuine original serial/unit/event. Reject with exact `23514 / G16_SERIAL_NONSTOCK_UNIT_INVALID` in the writer itself. Do **not** grant direct table DML, disable triggers, use a fake actor, or treat HTTP failure as SQL proof.

Before and after all attempted forgery, compare **both tenants'** shop-wide persisted `electronics_serial_events`, `stock_movements`, `cogs_stock_events`, `refund_records`, `idempotency_keys`, `invoice_payments`, `invoice_order_partial_returns`, `location_stock_events`, `electronics_serial_pack_events`, `audit_events`, `catalog_products.stock_on_hand` sum and `location_stock.physical_base` sum, plus original source product serial/physical custody facts. All equality assertions must hold.

## New same-shop wrong-original event SQL-level denial

A second direct `ozzyl_app` SECURITY DEFINER call uses the **first shop's genuine authorized owner/session**, an actual damaged RETURN_NONSTOCK serial unit A, and the **different** returned serial unit B's real signed original event. Unlike the foreign-shop attempt, this passes the shop-scoped unit lookup and proceeds to the effective original-event association guard. It fails exactly **SQLSTATE 23514 / G16_SERIAL_NONSTOCK_ORIGINAL_RECEIPT_REQUIRED**; source and foreign tenant refund/payment/stock/serial/COGS/pack/idempotency/audit counts and physical stock sums are identical before/after. Both tests execute in disposable PG18 without weakening roles or triggers. This is specifically **wrong original unit-event association**, not fabricated cross-historical line proof or same-XID partial return trigger corruption.

## Strengthened unchanged-ledger evidence

A2's separately invoked review of `51c5ad2a` scoped-PASSED the genuine foreign-shop unit and same-shop wrong-event SQL writer denials, but correctly found the original `ledgerForShop()` parity compared only counts and physical stock sums, not money/COGS amounts or existing-row content. The final A00 fixture now additionally captures both tenants' sums of `invoice_payments.amount_minor`, `refund_records.amount_minor`, `cogs_stock_events.cost_minor`, `stock_movements.delta_pieces` and deterministic ordered row-content digests of nine tables: `invoice_payments`, `refund_records`, `stock_movements`, `cogs_stock_events`, `electronics_serial_events`, `location_stock_events`, `idempotency_keys`, `electronics_serial_pack_events`, `audit_events`. It asserts exact before/after equality around both direct SQL denials, foreign-owner HTTP 409, and original source custody. Thus a hypothetical in-place mutation of any covered row would fail the test, not merely an extra insert/delete. **Original 232-schema authenticated nonstock-disposal command rerun exit 0, ~35.055 s, 14 original cases PASS**, no Production write.

This latest hash strengthening still awaits separate A2 source re-review; the earlier scoped verdict and overall A2 HOLD are not silently upgraded.

## Actual local execution

```sh
NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs nonstock-disposal
```

**Exit 0**, ~34.989 s, original source-owned Fastify/Pg18 **14-case** Nonstock Disposal suite passed including this direct SQL attempt, `AGENT6_G16_230_DISPOSABLE_CLEANUP PASS`, `A3_232_NONSTOCK_DISPOSAL_ORIGINAL_AUTHENTICATED_PASS`. Original case count not inflated by nested SQL assertions. No Production data write.

**Scope limitation:** Proves source-tenant serial/event cannot be reused by valid foreign merchant through the effective 232 SQL writer in this fixture. It does not demonstrate a second shop's separately produced original RETURNED event joined to a valid same-shop serial but wrong historical line, imported malformed pack genealogy, or privileged approved-writer same-XID corruption. Those and entire seven-source semantic equivalence still require independent A2 admission. No A6/Android/hardware signoff or Production deployment.
