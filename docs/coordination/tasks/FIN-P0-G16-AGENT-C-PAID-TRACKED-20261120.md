# FIN-P0 / Agent C — paid original tracked orders and atomic handover cash

Status: tested candidate; integration HOLD. No production changes.

- Base: `9edbdd88fce13ac362f61c4bb40442ac2ecdcc10` (A00 loose-GRN HTTP checkpoint, PR #117/#123).
- Task branch: `task/g16-fin-agent-c-20261120`; isolated server worktree `/data/pos/ozzyl-g16-fin-agent-c-20261120`.
- Ownership: Finance changes to original order repository, route/schema/shared contract, cash-shift repository, and STOCK-02 preflight/test; A00 must reconcile these shared paths with Agent D/B before integration. No candidate SQL or migration manifest edited.

## Executable integration

- Original tracked invoice is created unpaid inside the same transaction for ACTIVE stock orders. Existing restricted RESERVE SQL keeps its unpaid/new-row guard. Only after all original reservations and serial allocations succeed, append original payments and update original paid_minor with exact integer amount. Legacy and service flow retain existing behavior.
- Subsequent physical-order collection checks original source-location/issue-branch evidence; actual payment branch/session remains independently authorized. No stock write from a collection. Existing invoice lock and idempotency semantics remain.
- Optional original payment at physical handover uses the same original collection writer and same transaction/idempotency key as the handover; both event IDs returned. Invalid/overpayment rolls back the handover and all stock effects. Original SMS capability gate retained.
- Expected cash shift ID is compared with the locked current OPEN drawer before attributing cash, so a shift-close/reopen race cannot move a tracked-order payment to a different drawer.

## Executable evidence

Fresh isolated PostgreSQL 18 container `ozzyl-agent-c-fin-qa-20261120` at `127.0.0.1:55871/g16qa`, synthetic data only.
- `npm run typecheck` PASS after all source edits.
- `G16_QA_PORT=55871 node --import tsx scripts/g16-pg18-runtime-qa.ts` 36/36 PASS incl. 87 canonical migrations, candidate guards and original immediate sale, service payment, payout, unpaid void and tenant/security tests.
- `G16_QA_PORT=55871 node --import tsx scripts/g16-tracked-order-pg18-qa.ts` 13/13 PASS, expanded authenticated Fastify test: advance and full payment, partial handover, cross-branch collection, concurrent overpayment one winner, original money and stock parity, handover+cash replay, overpayment and wrong-shift rollback, actual owner/branch/shift attribution, late cash, concurrent same-key close, zero drawer variance, invalid initial collection branch rollback. Existing unpaid cancellation, tenant, reservation and handover concurrency cases preserved.
- Prior GRN/serial/ACL evidence is not counted as newly run. Existing SQL guards and migration history untouched.

## Integration limits

Certified only for original STOCK-02 supported PCS physical orders and existing service path. Actual ACTIVE Web/Capacitor tracked order branch/shift selectors and receipts, all location/serial/batch return and paid cancellation branches, supplier returns/settlement, exchange/refund payable, cashier handover, report/COGS/historical reconciliation and independent combined release certification remain open. The partial/full tracked return endpoint and supplier stock return retain fail-closed compatibility guards pending Agent D/B restricted original stock/serial boundaries. No parallel ledger or bypass. A00 to sequence shared source edits; no main merge, production migration, feature activation or deployment.
