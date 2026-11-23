# Agent 2 — Electronics, Serial, Warranty, Exchange and EMI final task-branch handoff
Date: 2026-11-23. Repository: `rahmatullahboss/ozzyl-billing-saas`.
Master plan: `docs/coordination/tasks/OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md`.
Integration baseline merged into this task branch: `6dbca238ae4efa32085e3ce0df0fc5d9da275795` (107 ordered QA-only SQL candidates, 87 registered unchanged).
Verified implementation source: `0ae887061e898095695f080fcd2f910d238d23bc`.
Task branch: `task/final-agent-b-serial-warranty-20261122`.

## Actual code changes in this work batch
- `src/showroom-emi-customer-read.ts`: owner- and shop-scoped read-only canonical EMI financial event history. Reads original `invoice_payments`, both full/partial `invoice_order_*returns`, and original `refund_records`; separates recorded external-method collection/refunds from G10 internal `EXCHANGE_CREDIT`. Preserves immutable original or replacement invoice/allocation identity. Rejects invented, altered, missing or duplicate `EXCHANGE_CREDIT` identity without the original restricted `g10_exchange_allocations`; validates exact payment, refund, return sums against `invoiceEmiEvidence`. No new accounting or money writer. Queries sequenced on one scoped `PoolClient` for pg9 compatibility.
- `src/showroom-emi-routes.ts`: adds `money` financial proof to original owner-only `GET /api/shops/:shopId/showroom-emi/:planId/history`; returns within original shop-scoped transaction. Cashier denied.
- `web/showroom-emi-api.ts`: typed `EmiHistory.money`, reuses original `POST /showroom-emi/:planId/cancel` authorized writer with idempotency key.
- `web/ShowroomEmiDashboard.tsx`: responsive owner cancellation form (reason + explicit understanding original invoice receivable remains); preserved same retry key after uncertain outcome. Displays actual canonical return credits, refund records, noncash exchange allocations and original/replacement invoice provenance; printable EMI statement shows breakdown. After collection, reschedule or cancellation, re-fetches server history and never knowingly prints an old snapshot. Before print, re-fetches original invoice payment events, current EMI balance and immutable history; refuses PDF when totals or invoice identities differ. No synthetic adjustment or automatic money mutation.
- `tests/showroom-emi-money-history.test.ts`: positive original/replacement allocation proof, split money, forged/missing provenance, drift and tenant denial.
- `tests/showroom-emi-pg.test.ts`: updates isolated QA-only minimal return-line synthetic fixture to current original `collectOrder` read shape, adds real PG18 canonical EMI return/refund history and noncash-without-allocation denial tests. Original 7 PG scenarios intact.
- `browser-tests/emi-customer.spec.ts`: 390px Chromium owner original plan/return/recorded refunds/cancellation; original receivable preserved; statement fresh print verifies payment history and rejects stale/altered amounts. Uses local mocked transport. It is not a physical Android device run.

## Posting and QA evidence
- Original legacy G10 checkout/return/cash/stock/warranty `node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only 0ae887061e898095695f080fcd2f910d238d23bc`: **58/58 PASS**, including same-value replacement, full extra collection for upgrade, owner physically confirmed exact cash difference for downgrade, concurrent claims, immutable old/new unit delivery/return/warranty receipts and same-key replay. Staged 102/103 only inside self-started disposable PG18. This is actual original legacy writer and **not** ACTIVE G16 admission.
- Isolated local Docker `postgres:18` / separate `emiqa_*` schema: `EMI_PG_TEST=1 ... tests/showroom-emi-pg.test.ts` **9/9 PASS**, original `collectOrder` actually posts invoice payments, idempotent same key and competing-key overcollection denial; real original EMI plan/create/reschedule/cancel event persistence and immutability, real return/refund projection, unapproved EXCHANGE_CREDIT denial, tenant isolation. Initial 2 failures were **test fixture missing original `invoice_order_partial_return_lines`**, corrected and fresh rerun PASS. All records synthetic; no production use.
- Focused source test battery: **60/60 PASS**, including original warranty/serial controls + EMI schedule, reconciliation, analytics/history/provenance.
- Chromium 390px owner/customer EMI: **5/5 PASS** including print invalidation and cancellation; original shared warranty-exchange browser evidence retained, no physical scanner testing.
- `npm run build` (TypeScript + Vite + server esbuild) **PASS**. Rollup warns about large existing chunks; does not affect build success. `git diff --check` PASS.
- No candidate migrations added or admitted by this branch; no production database touched. Original 107/107 QA schema is A00 integration evidence and not independently rerun by Agent 2 on this commit.

## V1 work matrix (not certification of complete release)
1. Prior Agent B source/branches recovered and A00 merged — implemented.
2–5. Serial receiving, exact selling/delivery, warranty dates and claim/repair history — original native PG18 certified lanes.
6. Physical repair handback original; **replacement actual legacy certified only**; ACTIVE pending.
7–11. Actual ACTIVE G16 warranty exchange, equal replacement, upgrade cash collection, downgrade cash payout and cross-branch stock/finance reconciliation — **P0 OPEN**. Existing G10 restricted executor must not be used to bypass G16 original branch, stock, finance, refund, warranty or EMI writers.
12. Admitted exact partial/full serial returns tested; special origins/ACTIVE exchange remain conditional.
13–15. EMI downpayment/terms/collection, overdue/upcoming, immutable reschedule — existing original PostgreSQL paths, with current real PG18 acceptance.
16. Return/refund/cancellation EMI read reconciliation and owner agreement cancellation completed; **cross-invoice ACTIVE exchange EMI schedule/receivable reallocation P0 OPEN**.
17. Original invoice and EMI receipts/digital customer invoice already exist; this batch adds canonical source-linked statement and safe fresh PDF. Customer public digital invoice and real provider/device parity require independent final A00 signoff.
18. Responsive shared React/Capacitor UI Chrome 390px PASS; **physical Android, USB/Bluetooth printer, scanner and actual release environment acceptance P0 OPEN**.

## Release handoff
A00 coordinates Agent 1 physical custody + Agent 3 financial authority + Agent 2 exact warranty/EMI evidence into **one approved protected ACTIVE G16 transaction**:
`lock original invoice/session/location → validate original delivered serial/warranty/EMI → canonical original inspected return/stock → original authorized credit/refund and actual payer collection/shift → canonical replacement invoice/serial delivery → immutable G10 allocation, claim resolution, EMI adjustment → one COMMIT + replay-original-receipt recovery`.
Must prove exact tenant/branch/auth/stock/EMI/COGS/warranty conservation, issuer/refund idempotency and failpoint rollback at every original physical and financial phase with fresh PostgreSQL 18 and browser/device evidence. Do not create parallel payment/stock ledgers, grant broad DB roles or bypass original capability gates. **V1 release HOLD until all mandatory ACTIVE posting, EMI exchange and final physical/browser/Android certification is complete.** Task branch push is not main merge or deployment.
