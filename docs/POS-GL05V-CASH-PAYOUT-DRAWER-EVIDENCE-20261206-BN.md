# GL-05V — Original Return Cash Payout / Drawer Evidence (Read-only)

**Date:** 2026-12-06 (Asia/Dhaka). **Feature source:** `6f8c495f532d0185c5295884214446e2eb342343`.

## Implementation

Extends the existing Owner-only, shop-scoped, REPEATABLE READ `Return/Partial Return Original COGS Source` GET with **existing** `refund_records`, `cash_refund_payouts`, `cash_drawer_events` and `cash_shifts` source witnesses. No new financial tables, SQL migration, privileges, service, HTTP write, auto posting or external credential.

- **Recorded CASH refund ≠ physically paid.** Reports the CASH refund record count/amount and separately the amount/count of existing immutable owner-confirmed `cash_refund_payouts`, plus recorded-only count.
- A paid-out source witness requires exactly linked refund and same amount/method, existing CASH_REFUND drawer event with the same payout ID, shift, cashier, owner actor, reason, reference, timestamp, no invoice payment link, and matching cash-shift cashier.
- Invalid/missing/malformed source data or a conflicting payout-event link yields `INTERNAL_CASH_PAYOUT_SOURCE_CONFLICT` and blocks any source candidate. Valid but **unpaid** recorded CASH refund has status `RECORDED_CASH_NOT_FULLY_DISBURSED` and does not itself invalidate physically proven original COGS; no cash payout is inferred.
- `NO_CASH_REFUNDS` does not mean a payout occurred. `INTERNAL_DRAWER_PAYOUT_MATCHED` means only **recorded internal** owner-attested drawer evidence matches; it does not prove customer handover, bank or mobile settlement, cash drawer independent count or an immutable COGS reversal.
- Owner UI displays exact source totals and status. No refund IDs, serials, cashier identity or private customer detail are added to API response. Existing `canPostJournal=false`, `refundMoneyReconciled=false` and `postedReversalJournal=false` remain unchanged.

## Local QA

- Exact-source `tests/gl05q-return-cogs-source.test.ts` **22/22 PASS** covering all previous GL05Q–U source invariants and GL05V recorded-only, matched drawer, missing/invalid/overpaid/double-count and no-cash semantics.
- Actual PostgreSQL18 restricted `ozzyl_app` read-only SQL `PREPARE/EXPLAIN` on all four current GET reader queries **4/4 PASS**, synthetic UUIDs, no real merchant data writes.
- `Dockerfile.pilot` and equivalent cache-split build attempts hit the 120-second tool timeout during TypeScript compilation on a heavily occupied shared VPS (35 users, load average ~42–45); **those attempts did not succeed**.
- Isolated exact-source Node.js **v22.23.2** using `npm ci --no-audit --no-fund` succeeded. Equivalent normal build stages then each **PASS**: `npx tsc --noEmit`, `npx vite build`, `npm run build:api`. Using the exact generated `dist/web` and `dist/server`, `ops/releases/Dockerfile.gl05v-from-verified-local-build` plus restrictive Dockerfile-specific build context successfully packaged `ozzyl-billing:gl05v-cash-evidence-6f8c495f-20261206`, with immutable OCI revision `6f8c495f532d0185c5295884214446e2eb342343`. Production was **not modified by build/QA**.
- Runtime packaging preserves Node22 production image, locked runtime dependency install, non-root user, runtime entrypoint and `dist/sql` from canonical pilot Dockerfile. The alternative packaging is documented because the canonical all-in-Docker build timed out on this shared host; no untested image was deployed.

## Remaining

Actual merchant refunds and drawer evidence validation, external cash/customer receipt verification, recorded bank/mobile provider settlement verification, original journal-receipt digest, COGS reversal and closing Inventory Asset balance remain open. Do not infer payout from a recorded refund or enable normal app journal posting.
