# A00 — Finance 236 warranty/refund selector ও deferred guard verification

**QA date:** 2026-11-27 (Asia/Dhaka)  
**Integration baseline:** `42c30c5b4b3369aa154a40ad4ddefa199ae629f3`  
**Scope:** immutable proposed 231 schema (87 registered + 144 forward) on one disposable PostgreSQL18.  
**Outcome:** **Effective DB guard-chain PASS; unauthorized real posting negative case NOT YET PROVEN; admission HOLD.**

## Observed effective-schema behavior

The final PostgreSQL `pg_get_functiondef()` for `g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)` includes `CASH`, `MANUAL_BANK`, `MANUAL_MOBILE`, `EXCHANGE_CREDIT`. The ordinary cash/manual branch checks same-transaction refund row, exact amount and a single refund record, but does **not** require `warranty_exchange_claim_id IS NULL` at the selector itself. Agent3's alternate 236 version does impose the NULL restriction. This is the exact unresolved predicate difference.

The **separate actual installed** `g16_tracked_refund_allocation_complete_guard()` function is invoked by an **enabled INITIALLY DEFERRED, DEFERRABLE constraint trigger attached to `refund_records`**. The QA checked `pg_trigger` and `pg_proc` in the *installed 231 database*, not merely file content. The guard additionally requires for claim-linked activity:

- claim `RESOLVED` and source refund/claim event in the **same PostgreSQL transaction ID**
- owner/cashier, branch and physical recorded refund amount conservation
- manual bank/mobile methods denied for claim-bound compensation
- `EXCHANGE_CREDIT` linked to original G10 allocation, refund and replacement payment in the same transaction
- `CASH` linked to the physical cash payout, drawer evidence and G10 allocation, with the required original identity.

This demonstrates a **layered commit-time fence** and explains why a tighter selector could be redundant. **It does not demonstrate that an actual unauthorized claim-bound cash-only posting is rejected**, because that full adversarial route/DB transaction was not exercised. Never classify that missing negative case as PASS; do not silently install Agent3's alternate overlay or change the pinned original 236.

## Reproducible verification

```sh
A00_G11_G16_231_SCHEMA_QA=YES A00_FINANCE_236_SOURCE_CHAIN_QA=YES NODE_ENV=test node scripts/a00-v1-231-migration-security-qa.mjs
```

Observed exit **0**, with:

- `A00_FINANCE_236_EFFECTIVE_SELECTOR_AND_DEFERRED_WARRANTY_G10_FENCE_PASS`
- exactly **one** enabled, deferred `refund_records` guard matching the expected function
- `A00_G11_G16_231_CANONICAL_PG18_PASS` — original 87 preserved, forced 245 rollback to 230, successful 231 install, replay zero, tamper rejection, dump/restore 231, temporary DB cleaned
- no live DB, SMS, bank/payment provider, or production change.

The earlier unmodified G16 cash/zero-backed, six warranty scenarios, real tracked nonstock COGS, G11 27/27, and G16 11/11 full-return positive QA remain independently documented; do not double-count as new tests here.

## Completion criteria

1. Agent3/Finance owner must construct a **genuine adversarial claim-bound CASH-only refund** on the full numbered 231-schema *using original protected writers and actor session*; prove transaction rejection, no cash/drawer/return/serial/stock writes after rollback and no claim event; test negative MANUAL_BANK/MOBILE, mixed/duplicate, wrong actor/shop/branch/session/epoch.
2. Verify authorized EXCHANGE_CREDIT-only and original G10+CASH split positive paths on exact final SHA, including immutable physical payout and post-restart idempotency.
3. If negative testing reveals a real bypass, prepare **one additive restrictive reviewed successor** after current proposal 245 (never mutate previous SQL). If effective deferred fence rejects all cases, keep 236 intact and record semantic equivalence with evidence.
4. The seven Serial/Custody/COGS overlays still require complete independent physical partial-return parity; final exact-SHA Agent5 certification, installation histories, physical Android10 and operator release gates remain HOLD.

**No Main merge, production SQL, migration admission, signed APK release or SMS activation.**
