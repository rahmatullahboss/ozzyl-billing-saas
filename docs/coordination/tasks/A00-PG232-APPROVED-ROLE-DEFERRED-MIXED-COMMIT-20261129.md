# A00 — Actual approved SQL writer same-XID deferred mixed-partition rejection

**Date:** 2026-11-29. **Base GitHub Main:** `1b15bfea3aaf3efa5b07bd3b459a94c759e46d73`.
**Task:** `task/a00-approved-role-deferred-mixed-20261129`.
**Change scope:** existing source-owned original authenticated `scripts/agent-a-sealed-sales-pg18-qa.ts`, original nested QA harness and A3 exact-232 adapter, no runtime, historical registered 87, proposed pinned 145, release flags or Production SQL changed.

## Concrete original business context

Reuses existing original Fastify + PostgreSQL 18 signed owner and actual paid tracked mixed one-line three-box order: two delivered original sealed boxes, one still reserved, two genuine original delivered Serial members in the damaged box, one original bank collection 600 minor. Existing 20-table deterministic row-content shop-ledger snapshot includes Finance, Stock, COGS, serial events and units, pack membership/custody, refund allocation, idempotency, and audit.

**Actual SQL role/constraint boundary:**
1. On a disposable owner connection, inside a single transaction and shop-local SQL context, insert a real partial-return header for the original invoice with original owner and 600 minor credit.
2. `SET LOCAL ROLE ozzyl_g16_bill_poster` (the existing approved NOLOGIN writer role). This is a **test-only privileged role simulation**, not a forged production session or app security bypass; original app role is not granted this direct power.
3. Through the approved-role INSERT privilege on `invoice_order_partial_return_lines`, insert a syntactically well-formed `damaged_unit_ids` containing the **two real original delivered Serial unit IDs**, with whole-box `quantity=3`, `received_quantity=2`, `unhanded_quantity=1`, `released_pieces=2`, `restocked_pieces=2`, original credit 600, inspected/restockable true. Deliberately omit matching same-XID original returned/restocked Serial and stock evidence.
4. Explicitly `SET CONSTRAINTS g16_partial_mixed_return_complete IMMEDIATE` in the same transaction, to exercise the **actual deferred trigger** before COMMIT. It raises exactly **SQLSTATE 23514 / SERIAL_PARTIAL_MIXED_INCOMPLETE**, rather than the earlier raw app role 42501 `g16_partial_return_line_guard`.
5. The transaction is rolled back by the fixture and the **20-table original row-count + deterministic content MD5 snapshot** is equal before/after.

The source-owned harness checks and prints a mandatory `A00_APPROVED_ROLE_DEFERRED_MIXED_COMMIT_DENIED_PASS` receipt when the original paid tracked case is selected; the A3 232 adapter also asserts that receipt, preventing a silent no-op PASS.

## Actual original authenticated context/test receipts

Both scoped source-owned commands exit **0**, original tracked-mixed selected **3/3 source cases** and private PG18 cleanup PASS:

```sh
NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs tracked-mixed
NODE_ENV=test A00_G16_232_HISTORICAL_COST_TRANSITION_QA=YES node scripts/a3-232-g16-business-qa.mjs tracked-mixed
```

- Normal paid original mixed/Nonstock recovery ~29.326s: `A00_APPROVED_ROLE_DEFERRED_MIXED_COMMIT_DENIED_PASS`, `A00_G16_232_ORIGINAL_TRACKED_MIXED_NONSTOCK_PASS`, `A3_232_TRACKED_MIXED_ORIGINAL_AUTHENTICATED_PASS`.
- Historical unknown-cost legacy COGS transition ~29.789s: same approved-role deferred denial receipt, `A00_G16_232_HISTORICAL_TRANSITION_ROLLBACK_PASS` and `A00_G16_232_TRACKED_NONSTOCK_HISTORICAL_TRANSITION_PASS`.

This is **new genuine deferred trigger execution** under an approved role with a real SQL-level orphan partition. It is not a normal user-authenticated HTTP bypass or a test that forges a valid complete-but-false collection of all RETURNED/RESTOCKED events with hacked privileged producer. The latter requires a different trusted-writer compromise/security model; previously passed signed-app wrong-original member/box and direct SQL foreign tenant writer negatives remain distinct, reusable evidence.

**Release:** A2 exact-SHA independent semantic admission and A6 final V1 certification remain HOLD until all mandatory SQL/security/historical data, independent encrypted R2 byte restore and Android physical merchant UAT evidence are reviewed. No technical admission flag flipped.
