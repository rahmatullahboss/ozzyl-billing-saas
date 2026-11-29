# A00 — PG232 mixed original return: distinct-key concurrent refund fence

**Date:** 2026-11-29. Base Main `29ebcba38e349fa3a00542a78186496e845d5b34`.
Branch: `task/a00-billing-pg232-concurrent-mixed-refund-20261129`.

## Exact original authenticated negative

Use existing real original Fastify and isolated PostgreSQL 18 'mixed whole Box and loose serial full return' fixture in `scripts/agent-a-sealed-sales-pg18-qa.ts`. Keep valid historical packed+loose invoice, original delivery, serial identities, preview and previous six malformed original-evidence negative assertions.

Instead of one full-return posting, concurrently send the **identical original request with two different idempotency keys** via original `POST /orders/:invoice/returns`. Require status array exactly `[201,409]`, one and only one `invoice_order_returns` row for original invoice, `refund_records` increase by exactly one, pack-inspection receipts increase by exactly one, exactly three original serial `RETURNED` and `RESTOCKED` events, unchanged other original finance and stock conservation assertions. The 409 must not post a second refund/stock/serial effect. This differs from prior two same-key idempotency-replay tests.

## Actual test

```sh
NODE_ENV=test A00_G16_232_FULL_RETURN_QA=YES node scripts/a00-v1-231-g16-full-returns-qa.mjs
```

Exit **0**, ~30.829 seconds. `A00_G16_FULL_232_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS`: **11 original cases** (not an increased count). Disposable PG18 cleanup PASS.

Only QA fixture source changed; runtime, all 87 registered and pinned 145 proposed SQL sources, source manifest and worker/image remain byte-identical. No customer data and no external settlement/provider activity.

## A2 scoped review feedback and strengthened complete ledger check

A2's independent read-only source audit of first test version `7b890294` found that refund+inspection deltas and winning serial event audit did not completely exclude a losing request's extra stock, COGS or idempotency side effects. A00 then added full exact original ledger expectations for **payment unchanged, stock movements +2, COGS events +2, serial events +6, location events +2, refunds +1, pack inspections +1 and idempotency records +1**, over the original before snapshot. This delta is tested on the original isolated 232-schema Fastify/PG18 fixture.

Repeat of the directly changed focused command exited **0**, approximately **30.633 seconds**. Source remains QA-only. The exact 409 error body was **not separately asserted**; status and complete financial/stock/serial/COGS/idempotency balance were. A2 must independently re-review this improved version before its own scoped verdict can advance.

## Admission boundary

This is evidence for once-only **full tracked mixed return** under independent idempotency keys. It does **not** prove every partially funded, delayed, cross-branch, historic unknown-cost or direct SQL same-XID partial partition exception. Independent A2 admission and A6 final certification remain HOLD. No actual Production migration or deploy.
