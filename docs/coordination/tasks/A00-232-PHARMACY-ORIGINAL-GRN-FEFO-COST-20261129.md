# A00 — Pharmacy original GRN / FEFO / COGS authenticated checks on proposed 232

**Date:** 2026-11-29 Asia/Dhaka. **Base source SHA:** `890394883c57139a37f136e58060862e49192bb2`. **Repo:** `rahmatullahboss/ozzyl-billing-saas`. QA-only change to `scripts/a00-v1-231-pharmacy-original-cost-qa.mjs`.

## Why tested

Scoped independent Serial/Custody review classified the omitted `agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql` as only partially equivalent to the reviewed final supplier-return/disposal split COGS writers. No alternate SQL should be admitted merely to make function names match. It is more informative to run the **original authenticated pharmacy source** on the full actually staged 232 schema to verify final business behavior.

## Executed original 8 cases, native PG18, newest 232

Initial explicit `A00_G16_232_PHARMACY_ORIGINAL_COST_QA=YES` invocation failed on unsupported mode, expected before QA adapter change. The new mode stages `a00-g11-owner-232-review-package.mjs`, updating only source-owned fixture's manifest count and QA receipt labels. The original 8 business scenario assertions remain unchanged and still run as real authenticated pharmacy location and inventory API calls.

```sh
env A00_G16_232_PHARMACY_ORIGINAL_COST_QA=YES NODE_ENV=test \
 node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs
```

**Exit 0, 26.709s**:
- `A00_G16_232_PHARMACY_ORIGINAL_GRN_VS_WAC_PASS`
- **8 original authenticated cases**, full numbered **232** PostgreSQL18.
- Original GRN-lot acquisition cost **500 minor units**, separate posted shop weighted-average cost **543 minor units**, verified without falsely substituting WAC for original source.
- Immutable GRN/manufacturer/evidence, exact local and global stock, location-specific FEFO, split-lot source records, Owner vs Cashier authorization, cross-shop tenant isolation, idempotent replay and privileged source/stock-write denial tested in original fixture.
- No unadmitted alternate pharmacy SQL applied, external provider activated, live stock or production DB mutated.
- Original disposable PG18 teardown `AGENT6_G16_230_DISPOSABLE_CLEANUP PASS`; inherited literal cleanup name reflects original fixture, not staged 232 ledger.

## Backward-compatible original 231

```sh
env A00_G16_231_PHARMACY_ORIGINAL_COST_QA=YES NODE_ENV=test \
 node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs
```

**Exit 0, 26.914s**, same original **8/8 PASS**, full numbered 231 and cleanup. The adapter maintains an explicit single mode selector and fails closed on external database environment variables.

## Limits

The targeted original pharmacy 8/8 evidence does not independently certify every Serial/Custody alternative's semantics or grant unconditional migration admission. Existing owner-attested canonical Production has **72 installed historical migrations**; all 145 additional proposals remain review-only, `productionSqlAuthorized:false`. Physical merchant Android10 scanner/USB/BT POS58/POS80 acceptance and entire independent V1 final certification remain required. No Production deploy was conducted.
