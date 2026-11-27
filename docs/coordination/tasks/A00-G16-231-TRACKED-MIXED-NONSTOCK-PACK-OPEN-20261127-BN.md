# A00 — Source-owned tracked paid mixed nonstock pack-open and COGS restore

**Date:** 2026-11-27 (Asia/Dhaka)
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Exact clean frozen source SHA tested:** `797acbe7579ec6dbd124039f2684a2181a2c6479`
**Authority:** Disposable PostgreSQL18 only; **production release HOLD**.

## Genuine original 231 source acceptance

Added `scripts/a00-v1-231-g16-tracked-mixed-nonstock-qa.mjs`, deliberately reusing the unchanged original `scripts/agent-a-sealed-sales-pg18-qa.ts` through the Agent6 original PostgreSQL18 source adapter and the reviewed complete **87 historical +144 proposed** migration manifest, not any unnumbered alternative.

Exactly three original authenticated groups selected: FORCE RLS/app no-generic-DML authority; original sealed carton/four boxes/loose GRN; and **tracked same invoice line mixed whole packs and remaining reservation cancellation**, with `AGENT_A_TRACKED_MIXED_PAID_QA=YES`, `AGENT_A_NONSTOCK_PACK_OPEN_QA=YES`, and `AGENT_A_TRACKED_NONSTOCK_RESTORE_QA=YES`.

The original business assertions cover actual paid MANUAL_BANK partial refund allocation 600 minor units from original payment, intact vs damaged 2-member Box physical partition, invalid serial/pack attack rejection, remaining 2 PCS reservation release, exact physical restock and original historical COGS +200, `RETURN_NONSTOCK` event provenance, physically witnessed HOLD and inspected damaged Box OPEN, wrong/duplicate member/replay rejection, zero extra inventory/COGS/cash on OPEN, original serial detached, and a **single authenticated SALVAGE_RESTORE** of 1 PCS with original source-backed `recoveredCogsMinor='100'`. It also checks duplicate salvage denial, sibling damaged nonstock isolation, exact movement/COGS lineage and no second credit.

The wrapper requires the real original source `AGENT_A_NONSTOCK_PACK_OPEN_PASS` and `AGENT_A_TRACKED_NONSTOCK_RESTORE_PASS` receipts before reporting PASS.

## Executed evidence

- Direct source-owned adapter: `A00_G16_231_TRACKED_MIXED_NONSTOCK_QA=YES NODE_ENV=test node scripts/a00-v1-231-g16-tracked-mixed-nonstock-qa.mjs` **EXIT 0**, 28.980s, original authenticated 3/3 groups and original disposable Docker cleanup **PASS**.
- Contract `node --test tests/a00-g16-231-tracked-mixed-nonstock-contract.test.mjs tests/a00-v1-231-frozen-source-acceptance.test.mjs`: **7/7 PASS**, after correcting one test string to match the genuine original `assert.deepEqual(finance.rows,...)` source assertion.
- Exact frozen clean SHA `797acbe7579ec6dbd124039f2684a2181a2c6479`:

```bash
A00_FROZEN_231_QA=YES NODE_ENV=test \
node scripts/a00-v1-231-frozen-source-acceptance.mjs \
 --sha=797acbe7579ec6dbd124039f2684a2181a2c6479 \
 --phase=core --case=G16_TRACKED_PAID_MIXED_NONSTOCK_OPEN_RESTORE
```

**EXIT 0**, 28.624s, `A00_FROZEN_231_CASE_PASS`, real original `A00_G16_231_TRACKED_MIXED_NONSTOCK_SOURCE_RECEIPT_PASS` and `A00_G16_231_ORIGINAL_TRACKED_MIXED_NONSTOCK_PASS`, `originalAuthenticatedCases:3`, `genuineTrackedPackOpenIdempotency:true`, cleanup PASS; `phaseComplete:false` because this was one scoped `--case`, not a full combined Core phase. Actual tested schema was 231 although inherited original cleanup marker contains `230`.

## Negative-test boundary: no fabricated unknown cost

An **experimental unmerged branch** `task/a00-231-tracked-mixed-nonstock-qa-20261127` tested the original **legacy** `AGENT_A_TRACKED_NONSTOCK_UNKNOWN_COST_QA` fixture. This was deliberately **not** promoted into Core or Integration:

1. Initially `salvageDestinationId` was null because this test omitted the original nonstock pack-open prerequisite; the 231 location reader correctly requires detached members. The original prerequisite was restored without modifying source guards.
2. With correct pack-open, the legacy fixture still expected `unknown_base>0` after an original immediate full return. The **current 231 effective COGS implementation instead had fully verified historical cost**, `on_hand_base=11`, `unknown_base=0`, `known_asset_minor=1100`. It correctly did **not** fabricate an unknown condition merely because the older fixture expected one.
3. Therefore this legacy 409/unproven-cost negative test is **not certified, not added to frozen Core, and not counted as PASS**. A **genuine original-cost-unknown tracked salvage situation**, if it exists in historical real-source data, remains unproven and must be separately exercised with real provenance rather than direct valuation manipulation, invented accounting, disabled guards or adjusted expected assertions.

## Remaining parallel SQL review boundary

Original `sql/candidates/serial_p0_joint_partial_nonstock_UNNUMBERED.sql` is excluded from the proposed 231 manifest; original SHA-256 is source-pinned in `docs/coordination/tasks/A00-G16-231-CUSTODY-EFFECTIVE-SCHEMA-AUDIT-20261127.json`. Its historical `g16_joint_serial_partial_complete` routine/trigger is absent in current 231, but original source-owned paid-return and nonstock/COGS paths now have a new real native PostgreSQL18 acceptance receipt. **Do not claim whole old-vs-current semantic equivalence** on this scoped receipt. Never apply this overlapping sidecar blindly.

All unresolved release gates remain: complete owner-attested actual installation census and fresh per-instance raw SHA history, 231 production migration admission, independent full V1 certification, final physical Android10 hardware/scanner/POS printers and owner Finance signoff, and explicit controlled cutover approval. No production database, live money/stock, signer, device, provider or deployment was touched.
