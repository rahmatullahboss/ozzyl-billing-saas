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

## 2026-11-23 continuation — signed Agent 3 finance correction ↔ EMI owner workflow

**Source commit**: `c721efb10e346ea26351645e3b715df03a863afb` (Agent B task branch, built and QA tested). Original A00 integration parent is `6dbca238ae4efa32085e3ce0df0fc5d9da275795`. Agent 3's latest signed correction source was separately reviewed at remote `d029026a`, but **not merged/cherry-picked into Agent B**; A00 owns safe integrated merge.

### Real executable Agent B scope
1. Owner EMI history reads original signed `invoice_payments` correction events **without** making them a receipt/refund/cash disbursement. On read it verifies `g16_correction_source_payment_id`, `g16_correction_review_id`, original positive source, same original method, exact original requested amount, immutable review audit, matching posted audit, recorded-only flags, and cumulative source cap. Every query remains shop-scoped; without installed candidate columns the `to_jsonb` adapter reads NULL. Wrong/invented cross-source, cash, review, duplicate audit and amount are denied.
2. Separate **gross recorded original payment**, negative **recorded correction**, **net original money**, and original G10 **noncash exchange credit** in immutable read-only customer statements and printed PDF. Existing positive original receipt history is not replaced by negative fake receipts; print compares gross original receipts to the original invoice and net signed payments to canonical current due.
3. Corrected down payment reopening more receivable than signed EMI principal now returns **`REVIEW_REQUIRED`**, preserves the original approved schedule and current canonical `finances.remainingDueMinor`, blocks reminders, refuses new installment collections at the **backend route inside original invoice lock**, and blocks misleading customer PDF. No synthetic new installment terms, cash, due or audit.
4. Owner can use the **existing authenticated, transactionally idempotent reschedule writer** to approve new terms. It appends new immutable revision/events using the exact source current receivable, retains the signed original, and re-enables collection only after readback. The reporting total separately includes review-required receivable in `reviewRequiredMinor`; it never fabricates dated overdue aging for an unsigned future schedule.
5. Shared Web/Capacitor EMI workspace now displays recorded corrections, original source ID, review-required warning, corrected net due, and owner-authorized reschedule. The Android component source is shared; **native Android device/print hardware was not tested**.

### QA on exact source
- **Original G10 real isolated PostgreSQL 18**: 58/58 PASS, `node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only c721efb10e346ea26351645e3b715df03a863afb` (actual legacy original writers, staged G10 candidate only in disposable PG; **not ACTIVE G16**).
- **Original EMI PostgreSQL 18**: 10/10 PASS in own `postgres:18` isolated 55492 disposable `emiqa_*` schemas; canonical original payment collection and owner reschedule actually posted; new signed correction **source data was seeded as synthetic Agent 3-shaped historical rows** for read/revision compatibility, **NOT posted by Agent 3's restricted SQL writer in this test**. Original history and due remain immutable; exact one additional approved owner reschedule and no fabricated refund.
- **Focused warranty + serial + EMI**: 64/64 PASS. New signed correction cases validate forged/missing audit, duplicate/over-source, wrong method/source and exact cash-vs-record-only separation.
- **Chromium 390px**: 6/6 PASS on mocked HTTP transport. REVIEW_REQUIRED prevents collection/print; owner reschedule restores collection; customer PDF prints post-correction gross/net accurately. **Not physical Android**.
- **`npm run build`** and **`git diff --check`**: PASS. Existing Vite large-chunk warnings unchanged.
- **No new migration and no production SQL / stock / refund / finance / bank mutation.** QA container must be disposed after this handoff.

### Remaining mandatory P0 — not satisfied by this patch
- Actual **ACTIVE G16 atomic warranty replacement/equal-value exchange/upgrade/downgrade** remains **OPEN**. Requires the **original** protected G16 location + cross-branch stock and original Agent 3 finance/refund/cash-drawer writer, one transaction lock order, immutable exact old/new serials, claim resolution, COGS and EMI across both invoices. Existing G10 legacy executor correctly refuses `G10_ACTIVE_LOCATION_WRITER_PENDING`; never bypass it.
- Agent 3 correction proposal is **QA_ONLY UNNUMBERED**, not admitted or deployed; A00 must independently merge it, verify full original signed-journal consumers with Agent B, and run actual restricted-writer ↔ EMI end-to-end on final composed SHA.
- Agent 1 latest cross-branch physical custody (`3ebe3a92`) is separately in task branch, not adopted by Agent B here; A00 must certify merge and original physical writer.
- Forward-only migration admission, provider/hardware acceptance, Android APK/camera/scanner/USB+Bluetooth printer, independent security/restore and release authority remain **HOLD**. No main merge or deployment.
