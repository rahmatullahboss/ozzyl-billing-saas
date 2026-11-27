# A00 — Authenticated immediate mixed-line nonstock salvage on exact full 231 PG18

**Date:** 2026-11-27 (Asia/Dhaka)
**Source SHA tested:** `2265f6a3b544b66746ca06bab3c12f74d0abb4cf`
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Authority:** Disposable QA only, **release HOLD**.

## New genuine original-source verification

Added `scripts/a00-v1-231-g16-immediate-mixed-salvage-qa.mjs` by reusing the original Agent6 / Agent A authenticated Fastify test fixture with existing original SQL and source-owned assertions. Adapted only the source-pinned complete 231 migration manifest (87 historical + 144 proposed), selected **three existing original business cases** and enabled the test-only branches `A00_IMMEDIATE_DAMAGED_ONLY_QA`, `AGENT_A_MIXED_LINE_QA`, and `AGENT_A_IMMEDIATE_NONSTOCK_RESTORE_QA`.

The original cases include: (1) FORCE RLS/app DML denial and restricted guards; (2) authentic carton/4-box/loose GRN; (3) original **same invoice line immediate refund with intact vs damaged pack split**, multiple malformed serial/pack partition rejections, concurrent idempotent exact refund, single original reversal, held nonstock member evidence, pack opening, exact salvage inspection/recovery of two serials, historical COGS bounded recovery, no extra refund or credit, and resale of the inspected recovered serial.

The original source-owned case selectors and assertions remain present and enabled; the adapting wrapper separately requires the inner original marker `AGENT_A_IMMEDIATE_NONSTOCK_RESTORE_PASS`. The test did **not** install any of the seven omitted parallel SQL alternatives or disable original guards.

## Genuine executed evidence

**Direct source-owned full-231 disposable PostgreSQL18 original fixture:** EXIT 0, 30.997s; original authenticated **3/3 PASS**, inner original salvage marker observed, cleanup PASS.

**Clean exact SHA frozen core opt-in:**

```bash
A00_FROZEN_231_QA=YES NODE_ENV=test \
node scripts/a00-v1-231-frozen-source-acceptance.mjs \
 --sha=2265f6a3b544b66746ca06bab3c12f74d0abb4cf \
 --phase=core --case=G16_IMMEDIATE_MIXED_SALVAGE
```

**EXIT 0, 29.068s**, actual isolated native PostgreSQL18, original authenticated 3/3 case group receipt:

- `A00_FROZEN_231_CASE_PASS` `G16_IMMEDIATE_MIXED_SALVAGE`.
- `A00_G16_231_IMMEDIATE_SALVAGE_SOURCE_RECEIPT_PASS`.
- `A00_G16_231_ORIGINAL_IMMEDIATE_MIXED_NONSTOCK_SALVAGE_PASS`.
- `AGENT6_G16_230_DISPOSABLE_CLEANUP PASS` (the historical marker string of the original adapter; effective test ledger was **231**, not 230).
- `phaseComplete:false` because only the named `--case` ran. `admitted:false`, `productionSqlAuthorized:false`, `finalIndependentAgent5Certified:false`, `ownerEstateAttestation:false`, `androidPhysicalMerchantCertified:false`, `productionDeploymentAuthorized:false`.

Contract `node --test tests/a00-g16-231-immediate-mixed-salvage-contract.test.mjs tests/a00-v1-231-frozen-source-acceptance.test.mjs` **6/6 PASS**, wrapper syntax **PASS**.

**Strictly scoped result:** original same-line immediate damage/saleable split and historical salvage recovery confirmed in the latest full 231 proposed schema, with real authenticated transaction/COGS/serial provenance, no invented ledger. This narrows nonstock semantic uncertainty for serial/COGS source review, but does **not** certify 7/7 omitted alternatives nor exact semantics of the different tracked partial nonstock proposal, old historical opening cost conflicts, or every exceptional physical disposition.

## Unresolved production prerequisites

- Owner-attested complete real installation census and fresh raw migration histories for each deployment; the known 72-raw canonical installation alone cannot authorize **87+144 proposed** production SQL.
- Exact remaining Serial/COGS alternative semantic diff, independent frozen full V1 acceptance, Finance owner adversarial signoff, physical Android10 USB/Bluetooth scanner and POS printer test, signed APK/AAB and controlled cutover approval.
- No Main merge, production migration, customer data write, Docker service restart, external provider activation, license/signing operation or deployment occurred.
