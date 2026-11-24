# AGENT 3 — Original funded Warranty Finance: source allocation (not final issuer)

**Date:** 2026-11-24 Asia/Dhaka
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Exact source base:** A00 `880b1356cc84faa90bc50b075269f4c8c0c03446`.
**Agent 2 reviewed pin:** `4484535f914b8ed10554c519fd92ddb894f8f06e`.
**Source branch:** `task/agent3-funded-warranty-finance-20261124`.
**Disposition:** **PARTIAL ORIGINAL-SOURCE IMPLEMENTATION / FUNDED 3/3 POSITIVE COMMIT NOT PROVEN / V1 NO-GO**. This is NOT a qualified final financial posting implementation, SQL admission or independent release certificate.

## Completed original Finance-only slice

New unnumbered proposal `sql/candidates/agent3_g16_warranty_paid_source_allocator_UNNUMBERED.sql` and existing-`PoolClient` adapter `src/commerce/exchange-g16-funded-payment-source.ts`:

- **No new payment/refund/stock/G10 money ledger.** Reuses existing original `g16_refund_payment_allocations` and its existing private, NOLOGIN `ozzyl_g16_refund_allocation_writer`; no app DML grant on the allocation table or G10. The authenticated original app may execute only the new narrowly validated source command in its existing transaction.
- Requires exact original approved warranty claim/return in the **current PostgreSQL XID**, non-restocked returned serial, immutable original SALE/known COGS, real new GRN serial delivered/warranted and original replacement SALE/known COGS, positive actual original paid-backed entitlement (not released due).
- Requires canonical G10 `EXCHANGE_CREDIT` refund+replacement payment+same-XID `g10_exchange_allocations` already posted by a separate authorized original money issuer; optional CASH downgrade must have the original 038 `cash_refund_payouts`, matching drawer, existing G10 103 split link, and same current XID. No fake provider/bank payout.
- Uses original invoice payment rows ordered by immutable receipt time, factoring previously used original allocations and source-correction amounts; appends each original payment attribution at most once, with original amount conservation, no overpayment, no cross-tenant/foreign-owner or repeated refund.
- The typed TS adapter rechecks exact fresh G10 allocation/claim/refund identity, source amount, original linked payment-rows and preserved `providerSettlementVerified:false`, `commitCertified:false`. A mock receipt alone **cannot** be reported as a committed transaction.

**This source can run only AFTER the authorized funded G10 issuer exists.** It is intentionally NOT a substitute for the missing same-transaction G16/G10 issuer. Do not activate it alone.

## Real isolated PostgreSQL 18 evidence (precise limit)

Dedicated loopback `127.0.0.1:55819/g16qa`, **synthetic disposable only**:
- Original **87/87 registered** SQL immutable, original A00 pinned **110/110 candidates** QA-only PASS.
- A00 nine pre-existing QA-only successors and exact one private Pharmacy provenance successor applied, all still **NOT_ADMITTED**.
- Provisional G10 079 and 103, Agent2 original source-lock/return/claim-resolution and its two funded 102/103 derivative proposals (loaded by exact SHA `4484535f...`, not imported into A00), plus only the new Agent3 source proposal applied **only to disposable DB**.
- Verified via direct catalog: `ozzyl_app` cannot INSERT into `g16_refund_payment_allocations` or `g10_exchange_allocations`; the original no-login G16 allocator can insert only into the original attribution table, not G10. The original 87 migration ledger remains unchanged.
- Real ordinary `ozzyl_app` LOGIN with a forged foreign/absent claim and actor cannot post the new protected original-source allocation; G10 and G16 source tables remain **zero new rows**.
- Focused new TS boundary tests check accepted **mocked source receipt only**, amount and owner/issuer validation, original cash-claim parsing, missing protected pair, absence of source rows and fabricated bank-settlement rejection. These are not positive funded PostgreSQL business commits.

## Exact original P0 blockers — A00/Agent2 joint decision required

1. Original `g16_apply_original_partial_return` requires *real external* CASH/BANK/MOBILE refund of the entire return `refund_minor`. Original Agent2 physical wrapper/header/serial proof is zero-refund-only. Paid-backed original 5000 paid 2000/credit 5000 needs `refund_minor=2000` and immutable original claim-bound money evidence. Do not treat the released **3000 unpaid EMI due** as customer funds.
2. G10 079/103/funded 102/103 requires **different real session LOGIN** for `EXCHANGE_CREDIT` and deferred `g10_assert_exchange_allocation`. Original G16 stock/return/claim requires `session_user='ozzyl_app'`. They **cannot** be two session_user identities on one PostgreSQL connection. A second connection is **NOT atomic**, and `SET ROLE` does not change `session_user`. The only acceptable next step is an A00-approved, claim-scoped protected original shared issuer with effective role/tenant/actor and positive exact source proof at both immediate INSERT and deferred COMMIT. No broad app grants or removal of login guards.
3. Original tracked refund `g16_tracked_refund_allocation_complete_guard` and original payment allocation writer reject `EXCHANGE_CREDIT`; the new narrowly scoped allocator fills original attribution **after** the protected issuer creates genuine original G10 receipts, but original deferrable guard needs a separately reviewed claim-scoped exception. For downgrade 1500 internal + 500 actual original CASH, only original 038 restricted physical payout/drawer and 103 split evidence qualify; no manual bank/mobile provider-fiction.
4. Same original transaction must include replacement `createOrder`, exact old/new serial and GRN/location/stock/COGS, one original G10 pair, signed old EMI release/cancel and replacement EMI, source-linked original `RESOLVED` warranty claim, exact-once key, owner/foreign/branch negative and crash/commit readback. No alternative money journal.
5. A00 alone owns migration admission and final integration. The original 87 and SHA-pinned 110 must remain immutable; all additional proposals are NOT_ADMITTED. Independent Agent5 certification is mandatory after **3/3 genuine positive** equal/upgrade/downgrade funded original PostgreSQL 18 COMMIT and complete rollback/replay proofs.

## Actual funded final acceptance still required

| Original scenario | Original 5000 / paid 2000 | Internal credit | Actual additional money | Certified replacement due | Current funded status |
| --- | ---: | ---: | --- | ---: | --- |
| EQUAL 5000 | 3000 original unpaid principal released | 2000 | 0 | 3000 | **BLOCKED** |
| UPGRADE 6000 | 3000 released | 2000 | optional genuine 1000 collection | 3000 after that collection | **BLOCKED** |
| DOWNGRADE 1500 | 3000 released | 1500 | 500 genuinely owner-attested physical CASH refund with original drawer | 0 | **BLOCKED** |

No original funded 3/3 successful COMMIT has been observed, and this branch must not be represented as delivering it. It is a narrowly staged source component and independently testable pre-admission handoff for the original A00/Agent2 shared money authority. **No production SQL, main merge, grant activation or deployment.**
