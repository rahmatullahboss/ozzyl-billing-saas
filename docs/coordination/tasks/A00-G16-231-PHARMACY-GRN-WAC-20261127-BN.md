# A00 — Original pharmacy GRN acquisition vs posted shop WAC on 231 PostgreSQL18

**Date:** 2026-11-27 (Asia/Dhaka). **Repository:** `rahmatullahboss/ozzyl-billing-saas`.
**Exact clean source SHA tested in frozen runner:** `7691c9c6908acfbfd626bfb911e1dbe9e64f21b4`.
**Scope:** Complete numbered **231 proposed** ledger in a new disposable PostgreSQL18; 87 original historical source +144 proposed review-only forwards. Production SQL not admitted.

## Original authenticated cost evidence

Added `scripts/a00-v1-231-pharmacy-original-cost-qa.mjs`: adapts the **original, existing** authenticated Fastify/PG18 source `scripts/a00-g16-pharmacy-location-http-qa.ts` to the full 231 review manifest while preserving all original pharmacy/COGS sale and source assertions.

Original fixture **8/8 PASS**, including:

1. Original immutable GRN purchase lots at distinct sale locations;
2. Mandatory manufacturer and source-cost evidence, immutable purchase source and read isolation;
3. Original **lot acquisition cost 500 minor units** compared to **posted shop WAC 543 minor units**, original single invoice, no price/cost conflation and cashier access **403**;
4. Location FEFO uses the correct branch (not another branch's older lot), exact split source and idempotent invoice replay;
5. Original shortage rejection, recalled local lot blocking without blocking another branch, whole selling-unit pack FEFO, and owner-only ACL/tenant RLS/proof-writer protection.

This demonstrates source-preserving presentation and posted COGS reconciliation on the currently proposed complete 231. It is **not** a full certification of all pharmacy lot-loss, supplier return, expiry, transfer, unknown-opening, or every old alternative SQL case.

## Strict 231 operator credential guard and fixture adaptation

The first original 87-ledger test fixture asserted same-person synthetic operator approval, which the **stronger** 231 guard correctly refused: `PHARMACY_INDEPENDENT_OPERATOR_VERIFICATION_REQUIRED`. The unmodified canonical code guard remains enforced.

Instead of weakening SQL or security, the adapter selects the original pharmacy source's **already existing independently verified synthetic operator setup** for the disposable 231 fixture. It preserves its original scenarios and cost assertions and does not set the SQL-alternative installation opt-in flags. An initial adapter source-string whitespace mismatch correctly failed closed and was repaired. No original test assertion was removed or bypassed.

## Executed exact-SHA proof

Direct source-owned 231 adapter `A00_G16_231_PHARMACY_ORIGINAL_COST_QA=YES NODE_ENV=test node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs`: **exit 0, 29.561 seconds**, original 8/8 authenticated cases, `A00_G16_231_PHARMACY_ORIGINAL_GRN_VS_WAC_PASS`, `A00_G16_231_PHARMACY_COGS_ORIGINAL_SOURCE_COMPLETE_PASS`, actual receipt `"sourceOwnedOriginalLotCostMinor":500`, `"postedWacMinor":543`, disposable cleanup PASS.

Frozen release source runner at precise clean SHA:

```bash
A00_FROZEN_231_QA=YES NODE_ENV=test \
node scripts/a00-v1-231-frozen-source-acceptance.mjs \
 --sha=7691c9c6908acfbfd626bfb911e1dbe9e64f21b4 \
 --phase=core --case=G16_PHARMACY_ORIGINAL_COST_FEFO
```

**Exit 0, 26.791 seconds**. `A00_FROZEN_231_CASE_PASS`, original 8-case markers, 500-vs-543 original source values, `AGENT6_G16_230_DISPOSABLE_CLEANUP PASS`. The inherited QA cleanup label contains `230` but the actual installed disposable ledger is **231**. The one selected core case correctly reports `phaseComplete:false`, `admitted:false`, `productionSqlAuthorized:false`, `finalIndependentAgent5Certified:false`, `ownerEstateAttestation:false`, `androidPhysicalMerchantCertified:false`, `productionDeploymentAuthorized:false`.

Contract `node --test tests/a00-g16-231-pharmacy-original-cost-contract.test.mjs tests/a00-v1-231-frozen-source-acceptance.test.mjs` **7/7 PASS**, syntax PASS.

## Omitted parallel SQL and release scope

The old `sql/candidates/agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql` is **not** in the numbered 231 proposed manifest. Its original pinned SHA-256 remains source-verified, and the old `cogs_record_stock_movement` alternative must **not** be applied over the effective numbered source. This source-owned pharmacy cost/FEFO case narrows but does not certify full exact semantics of that old jointly merged pharmacy+COGS alternate.

Release remains **HOLD** pending full actual installed database census/attestation and fresh raw checksum history at every installation, reviewed SQL migration approval, remaining Serial/COGS exceptional semantics and Finance owner signoff, full independent frozen-SHA V1 acceptance, physical signed Android10 USB/BT printing/scanner UAT, and controlled production cutover.

**No Main merge, live PostgreSQL query/mutation, production migration, finance posting, signer use, provider activation, physical hardware access, or deployment was performed in this work.**
