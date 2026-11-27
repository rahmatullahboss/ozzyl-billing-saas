# A00 — Frozen-source historical unknown-cost COGS acceptance

**Date:** 2026-11-27 · **Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Exact source tested:** `041345c1dfad01969c3dd469748e157afe5d9a4a`.
**Scope:** Frozen 231 **core** opt-in only; no production SQL or live data.

## Verified exact-SHA command

```bash
A00_FROZEN_231_QA=YES NODE_ENV=test \
node scripts/a00-v1-231-frozen-source-acceptance.mjs \
 --sha=041345c1dfad01969c3dd469748e157afe5d9a4a \
 --phase=core --case=G16_HISTORICAL_UNKNOWN_COST
```

**Exit 0** in 33.4 seconds, real **disposable PostgreSQL18**, clean source SHA, production DB untouched. Markers:

- `A00_FROZEN_231_CASE_PASS` with id `G16_HISTORICAL_UNKNOWN_COST`.
- `A00_G16_231_HISTORICAL_UNKNOWN_COST_NO_FABRICATION_PASS`.
- `A00_G16_231_ORIGINAL_TRACKED_PAID_PARTIAL_PHYSICAL_COGS_PASS`; 3/3 original authenticated partial return business cases.
- `A00_FROZEN_231_PHASE_PASS` with `phaseComplete:false` because a single `--case` was selected, `proposedMigrationCount:231`, and explicit `admitted:false`, `productionSqlAuthorized:false`, `finalIndependentAgent5Certified:false`, `ownerEstateAttestation:false`, `androidPhysicalMerchantCertified:false`, `productionDeploymentAuthorized:false`.

Additional `node --test tests/a00-v1-231-historical-unknown-cost-core.test.mjs tests/a00-v1-231-frozen-source-acceptance.test.mjs` **6/6 PASS**, original legacy-stock QA contract **2/2 PASS**, `node --check` PASS. The first contract attempts contained brittle textual assertions and were corrected; only the final exact-SHA six tests and actual PG18 receipt are accepted.

The wrapper enforces a second independent original Fastify/PostgreSQL18 scenario using unpriced 5-PCS pre-existing inventory; a 2-PCS original authenticated sale preserves `cost_minor=NULL`, `unknown_base=3`, `unknown_after=3`, `known_asset_minor=0`, one original SALE COGS event, and a same-key invoice replay. The older successful original 3-case serialized paid mixed return is unchanged.

The new distinct `G16_HISTORICAL_UNKNOWN_COST` case in frozen **core** is mandatory only when the complete core phase is selected and cannot be counted as a full release certification from its isolated `--case` result.

## Current release decision

**HOLD.** This is technical test coverage only. Owner-attested complete installed Billing PG18 estate, current per-installation raw histories and migration admission, 7 Serial/COGS alternative semantics, remaining Finance/merchant adversarial work, final independent full-SHA Agent5, physical Android10/USB/BT printer/scanner and signed APK tests, and authorized controlled cutover remain separate hard gates. Do not deploy solely from the new PASS marker; do not change original 87 migration checksums, admit the 144 proposed forwards, or merge unreleased V1 into Main.
