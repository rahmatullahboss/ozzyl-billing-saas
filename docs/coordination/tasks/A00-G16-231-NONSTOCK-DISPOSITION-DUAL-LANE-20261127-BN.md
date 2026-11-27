# A00 — Original nonstock disposition: tracked + immediate separate PG18 acceptance

**Date:** 2026-11-27 · **Repository:** `rahmatullahboss/ozzyl-billing-saas`.
**Exact clean tested source SHA:** `79ec138ae6d4a0a89db54638d985e810a3180545`.
**Release status:** **HOLD** — no production schema, money, device or deployment authorization.

## Why the two lanes are isolated

A first combined source-owned review ran 14 original business cases successfully, then an extra immediate-damaged request in the **same** synthetic authenticated Fastify session returned **HTTP 429** rather than the original expected HTTP 409. The outer wrapper correctly failed: it did not bypass or weaken the original assertion. This was cumulative session rate limiting; it is **not** proof that an unknown stock/Finance mutation succeeded. The disposable database was cleaned.

To preserve the genuine production rate limiter **and** test both original paths with no simplified assertions, the final QA uses **two separate clean disposable PostgreSQL18 fixtures**. Neither fixture disables rate limiting, omits original negative checks, invents a ledger writer or runs an excluded SQL alternative.

## Tracked-order damaged nonstock return/disposal

`scripts/a00-v1-231-g16-nonstock-disposal-qa.mjs` reuses source-owned `scripts/agent-a-sealed-sales-pg18-qa.ts` through the Agent6 full-231 source adapter. Original selected case groups: **14/14** (11 previously verified baseline + 3 additional original cases):

- Original immediate Carton+Box+loose refund with exact SALE reversal and idempotency;
- Original whole sealed supplier return preserving purchase GRN and accounts payable;
- **Original damaged tracked partial-order return** with complete member receipt, wrong/duplicated/mismatched serial rejects, original `RETURN_NONSTOCK` serial/evidence identities, physical quarantine `HOLD`, salvage inspect/reject and witnessed `DISPOSE`, no additional stock/money and denial of reopening damaged pack.

Requires real `AGENT_A_NONSTOCK_SALVAGE_QA=YES`; original fixture's case-label assertions remain mandatory. This is original authenticated local HTTP + protected 231 PostgreSQL18, not a handcrafted SQL success marker.

**Direct runner:** exit 0, 33.081s. **Exact clean frozen case:**

```bash
A00_FROZEN_231_QA=YES NODE_ENV=test node scripts/a00-v1-231-frozen-source-acceptance.mjs \
 --sha=79ec138ae6d4a0a89db54638d985e810a3180545 \
 --phase=core --case=G16_TRACKED_NONSTOCK_DISPOSAL
```

**Exit 0 (34.314s)**, `A00_FROZEN_231_CASE_PASS`, `A00_G16_231_ORIGINAL_NONSTOCK_DISPOSAL_PASS`, `"originalAuthenticatedCases":14`, `"scopedOriginalAdditionalCases":3`, original disposable cleanup PASS.

## Immediate-sale damaged nonstock refund/disposal

`scripts/a00-v1-231-g16-immediate-nonstock-disposal-qa.mjs` starts a **new** isolated fixture, using the original role/GRN setup plus the original `damaged immediate original pack refund keeps sale cost and exact nonstock receipt` scenario.

Original **3/3** source-owned groups (2 baseline + 1 new): a real newly received sealed Box, real original sale, rejected invalid damaged serial partitions, original MANUAL_BANK refund without fake stock reentry/reversal, original `RETURN_NONSTOCK` member evidence and quarantine, SALVAGE_INSPECT/SALVAGE_REJECT workflow, immutable witnessed physical disposal, no second credit/cash, duplicate rejection and no reopening. Original rate limiter untouched.

**Direct runner:** exit 0 (27.671s). **Exact clean frozen case:**

```bash
A00_FROZEN_231_QA=YES NODE_ENV=test node scripts/a00-v1-231-frozen-source-acceptance.mjs \
 --sha=79ec138ae6d4a0a89db54638d985e810a3180545 \
 --phase=core --case=G16_IMMEDIATE_NONSTOCK_DISPOSAL
```

**Exit 0 (28.133s)**; `A00_FROZEN_231_CASE_PASS`, `A00_G16_231_ORIGINAL_IMMEDIATE_NONSTOCK_DISPOSAL_PASS`, `"originalAuthenticatedCases":3`, `"scopedOriginalAdditionalCases":1`, original cleanup PASS.

Both original receipts show **231** migration ledger even though the inherited disposable-cleanup marker still contains `230` in its historical name. The two successful source-owned groups reuse baseline scenarios; do not count all 17 as newly distinct requirements.

## Source review, assertions and release boundary

- The current effective 231 migration manifest carries **87 immutable historical +144 proposed**, `productionSqlAuthorized:false` and `ADMISSION_HOLD`. Original SQL and role guards unchanged.
- The two excluded SQL alternatives `serial_p0_g16_nonstock_disposition_UNNUMBERED.sql` and `serial_p0_joint_nonstock_disposition_UNNUMBERED.sql` remain **excluded** and match their source-pinned SHA-256 values. They define overlapping `g16_serial_nonstock_event_guard` and `g16_serial_nonstock_disposition` writers, which must **not** be applied blindly. Original authenticated disposition evidence narrows the risk, but full semantic equivalence is **not** certified.
- Contract `node --test tests/a00-g16-231-nonstock-disposal-contract.test.mjs tests/a00-v1-231-frozen-source-acceptance.test.mjs` **8/8 PASS** after correcting quote-style textual contract expectations; both new wrapper syntax checks PASS.
- Each frozen run intentionally reports `phaseComplete:false` because only one `--case` was selected. The final entire core, security and independent V1 acceptance is not hereby certified.

### Outstanding production gates

Owner-attested complete installed Billing database inventory and fresh raw migration history at **every actual installation**, authorized per-installation cutover admission, outstanding Serial/COGS exceptional semantics and Finance signoff, independent entire-V1 frozen SHA certification, signed merchant Android10 USB/BT scanner/printer hardware UAT and approved controlled deployment. Existing backup+media restore evidence alone cannot authorize production.

**No Main merge, production migration, live customer financial/stock mutation, Docker service restart, SMS/provider activation, APK signing or deployment was performed for this QA.**
