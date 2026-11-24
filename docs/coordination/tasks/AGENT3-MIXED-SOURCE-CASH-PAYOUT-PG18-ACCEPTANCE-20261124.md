# Agent 3 — Mixed-source physically recorded CASH refund acceptance (QA only)
Date: 2026-11-24 (Asia/Dhaka)
Repository: rahmatullahboss/ozzyl-billing-saas
Task branch: `task/agent3-mixed-source-physical-refund-qa-20261124`
Exact A00 base: `de25b91ebfdd02357c603ba5783a6d177354a2db`

## Source-first classification
The original immediate CASH_SALE method-only correction, physical Cash Shift/Refund original writer, mixed-source allocation and supplier settlement already exist in A00. This branch **does not duplicate or change any financial runtime source, numbered migration, original registered SQL, 110-entry pinned QA manifest, React or Android code**. It extends an existing authenticated PG18 script with the previously unproven original mixed-source full physical CASH payout and adds one isolated, guarded nine-overlay QA loader.

## Actual isolated execution
Disposable `postgres:18-alpine`, loopback `127.0.0.1:55887/g16qa`, synthetic accounts only. The existing `a00-combined-candidate-fresh-pg18-qa.ts` applied original **87/87 registered migrations** plus SHA-pinned **110/110 QA candidate SQL**, exit 0. The new `agent3-mixed-refund-nine-overlay-qa.ts` applied the **nine A00-staged QA_ONLY/NOT_ADMITTED** successors in original documented order, **9/9 PASS**, transactionally, without registration; ledger still **87**. Effective permissions: redundant legacy `g16_adjust_original_cash_drawer` denied to `ozzyl_app`; existing `g16_post_original_manual_drawer` permitted.

`AGENT3_IMMEDIATE_DISPOSABLE_QA=YES G16_QA_PORT=55887 node --import tsx scripts/agent3-immediate-cash-method-pg18-qa.ts` — **PASS, exit 0** against actual authenticated Fastify and PostgreSQL original writers. In addition to its pre-existing immediate CASH→Mobile, Bank→CASH, correction/replay, inspected full refund and source attribution:
- Created real original immediate Fastify checkout with payment **CASH 40 + MANUAL_BANK 60**, original location-tracked PCS physical stock/valuation.
- Original inspected full return recorded **CASH 100** as recorded-only, with original refund allocation **CASH 40 + MANUAL_BANK 60**. Cash payout count remained zero until separately confirmed.
- A partial `40` full-refund payout request rejected; cashier and foreign shop rejected. Authorized owner separately recorded verified full **CASH 100** physical handout; original restricted payout created **exactly one linked CASH_REFUND drawer event, 100**, as witnessed through SQL.
- Same-key idempotent replay returned the same payout. Different-key double payment rejected.
- Cash Shift original expected balance **20**, counted **20**, variance **0**; closing succeeded. Internal bank/provider settlement remained unverified and no new expense was posted.
- Genuine original physical cost verification added at two real immediate checkout/refund rows: original SALE `2 rows / 80 minor`, linked REFUND `2 rows / 80 minor` (zero net COGS), known valuation restored to `physical 10 / asset 400 minor / unknown 0`. Source cannot silently write off or double count costs when payment method changes.
- Original branch report preserved `auditedNetProfit=false`, `bankSettlementIncluded=false`, `verifiedSaleCogsMinor=80`, `verifiedRecoveredCogsMinor=80`. The two intentionally synthetic method-only historical invoices have no canonical sale lines, so `coverage=INCOMPLETE_UNKNOWN` and `recordedOperatingResultMinor=null`: incomplete historical source is **never reported as audited profit**.
- This added WAC/unknown-profit assertion was rerun against fresh disposable PG18 on `127.0.0.1:55879/g16qa` after clean 87+110+9 SQL apply; full authenticated Fastify script **PASS, exit 0**, Docker to be stopped and removed. It is original-source QA, not full lifetime audited P/L.
- No fabricated provider transfer or second money journal. All original 87 registered migration rows retained.

Further focused unit/source `node --import tsx --test tests/cash-shift-reconciliation.test.ts tests/g16-immediate-refund-allocation-evidence.test.ts tests/g16-supplier-settlement-evidence.test.ts tests/supplier-paid-return-money.test.ts tests/g16-recorded-operating-result.test.ts`: **27/27 PASS, 0 skipped, 0 failed**. `npm run typecheck`: **PASS**.

## Evidence limitations / A00 admission decision
The cash handout here is an **owner-attested synthetic database/API transaction**, not independently observed real merchant/customer cash. Bank and mobile methods are recorded-only and do not verify external settlement. This is task-branch QA-only evidence, **NOT** independent Agent 5 final same-SHA certificate, SQL migration admission, live physical operator/device acceptance, or certified audited net Profit/Loss. A00 must compare latest integration SHA, accept only unique test deltas, verify all installed ledgers and forward-only grants/migrations, and retain LIVE V1 NO-GO until ACTIVE G16 exchange/EMI original posting, complete Pharmacy, signed mixed-source acceptance, lifetime WAC/COGS and independent release gates pass. **No main merge, production SQL, activation or deployment.**
