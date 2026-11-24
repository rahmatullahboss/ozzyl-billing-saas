# Agent 5 — Independent QA v0.8: New current A00 strict-race and WAC PASS; Pharmacy provenance FAIL

**Date:** 2026-11-24 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Exact pinned independently executed A00 source:** `8988582e187355adaefe147c4986edf3ddbb012b`  
**QA branch:** `qa/agent5-independent-v1-cert-20261123`  
**Disposition:** **INTERIM NO-GO / INDEPENDENT PHARMACY SECURITY FAIL. NOT FINAL FROZEN-SHA CERTIFICATION.**

## Delta-first interpretation

Since Agent5's prior independent PG18 FAIL on A00 `887ef83e253f250caf6b1303a62862efb15a5cca`, A00 has accepted the existing Pharmacy finding in the Master Tracker and published Agent6 R7 documentation. Source delta is **test-only strict Pharmacy race rejection oracle** (`91cbc8c...`) and **test-only WAC/unknown-profit checks** (`4d84c32...`), then documentation (`d2b01b2...`, `8988582...`). **No production SQL claim-provenance fix, runtime writer change, new approved forward migration, or positive ACTIVE G16/G10 exchange POST was introduced.**

### Actual independently executed on 8988582e

A single freshly created dedicated disposable PostgreSQL **18-alpine** database at `127.0.0.1:55869/g16qa`, Docker name `ozzyl-agent5-v08-55869`, automatically removed with `--rm`. The original A00 checkout `git rev-parse HEAD` was checked against the remote exact SHA. The entire database was destroyed after testing. Nothing was written to production, shared database, main, or another Agent's files.

| Command / test | Actual independent result | Scope / limits |
| --- | --- | --- |
| `A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55869 node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts` | **PASS, exit 0**: 110/110 pinned QA candidate scripts, original 87 registered history unchanged | Unnumbered candidate SQL is NOT_ADMITTED. |
| `AGENT3_MIXED_DISPOSABLE_QA=YES G16_QA_PORT=55869 node --import tsx scripts/agent3-mixed-refund-nine-overlay-qa.ts` | **PASS, exit 0**: 9/9 original A00 successor scripts, 87 unchanged; legacy drawer app EXECUTE denied, original canonical drawer remains allowed | Synthetic QA only. |
| `AGENT3_IMMEDIATE_DISPOSABLE_QA=YES G16_QA_PORT=55869 node --import tsx scripts/agent3-immediate-cash-method-pg18-qa.ts` | **PASS, exit 0, six real checkpoint lines**. **New:** original two sales/refunds produce immutable SALE 2 events/80 minor and REFUND 2 events/80 minor, WAC restored inventory 10, known asset 400, unknown 0, and incomplete historical synthetic lines yield `auditedNetProfit=false`, `coverage='INCOMPLETE_UNKNOWN'`, `recordedOperatingResultMinor=null`. Existing original mixed CASH 40/BANK 60 recorded refund then restricted actual original CASH 100 payout, shift/replay/wrong-role and no fictional bank settlement still PASS. | Synthetic merchant original Fastify/PG18, not a real bank/provider or physical customer cash handoff. |
| Full affected original Pharmacy Fastify/PG18 claim/return/expiry/FEFO/supplier/damage/multi-unit/race compatible flag group, including `AGENT4_PHARMACY_RESERVE_DISPATCH_RACE_QA=YES` | **32/32 PASS, exit 0**. New strict denial oracle demands source insufficiency or Pharmacy claim shortfall; three genuine concurrent **reservation-first** races, plus one **ordered**, not simultaneous, dispatch-first control. | Real original SQL and authenticated Fastify with synthetic operator/medicine fixtures; not full buyer React checkout/physical pharmacy. |
| New Agent5 standalone, scoped, **read-only of persistent data** / transactionally rolled-back direct SQL security regression `scripts/agent5-pharmacy-evidence-provenance-pg18-qa.mjs` (same exact source tested via `node --input-type=module -e`) | **FAIL BY DESIGN, exit 1** on existing vulnerable A00. Before hostile attempt, actual original RESERVE `delta_reserved_base=5`, evidence sum **5**. Hostile `SET LOCAL ROLE ozzyl_g16_bill_poster` with same-shop `app.shop_id`, real original event/invoice/line/location/product and a different valid same-product batch accepted **+1**, raising in-transaction evidence to **6** despite original reservation 5. Test `ROLLBACK` ensured no synthetic hostile row persisted. | This is a proven internal restricted-role evidence provenance/physical conservation gap on **QA-only unadmitted SQL**, not an external user API exploit or current installed production issue. |
| Negative controls in that same permanent regression | **3/3 PASS**, SQLSTATE **42501**: ordinary app same shop, correction writer same shop, bill poster foreign shop. | RLS/role isolation works for those cases; does not close authorized restricted same-tenant forgery. |

## Permanent failing regression for fix acceptance

**New test-only code:** `scripts/agent5-pharmacy-evidence-provenance-pg18-qa.mjs` on Agent5 QA branch; source commit `34a24e51b080dc93552a1bd871b1f2d4b2ad44b9`.

Run only after a **fresh disposable** PG18 instance with exact canonical 87+110+9 QA overlay and one existing original Pharmacy Fastify operator-verified fixture created by `scripts/a00-g16-pharmacy-location-http-qa.ts` (using `A00_COMBINED_DISPOSABLE_QA=YES AGENT_C_PHARMACY_LOSS_QA=YES AGENT_C_PHARMACY_DISPOSAL_QA=YES AGENT4_PHARMACY_POSTING_QA=YES`). For the QA branch script:
```sh
AGENT5_PHARMACY_CLAIM_DISPOSABLE_QA=YES G16_QA_PORT=55xxx node scripts/agent5-pharmacy-evidence-provenance-pg18-qa.mjs
```
Use an actual exclusive free 55xxx port, not literally `55xxx`. Script refuses production and explicit existing DB connection variables; requires local `g16qa`, PostgreSQL 18, installed ledger count 87, and real existing original source proof. It rejects unrelated SQL/fixture errors as false PASS. The hostile attempted INSERT is always **rolled back**, and the script checks the original evidence sum after rollback. Exit 1 is the **expected failure on current vulnerable source**. The final fix must make this script exit **0** for a legitimate provenance denial while preserving exact original original multi-batch RESERVE/HANDOVER/RELEASE.

**Note:** Previous v0.7 separately proved that the *same* valid-FK restricted-role forged row **could COMMIT**, producing phantom `pharmacy_g16_batch_claims` 1 while original `location_stock.reserved_base=0`. This v0.8 test deliberately avoids persisting it; it is not a false downgrade of the committed evidence in v0.7.

## Handoff / specific acceptance

A00 and the Pharmacy source owner must implement one narrow original-source-provenance protection. Preserve existing original restricted bill-poster trigger and RLS. A correct fix should reject the explicit same-shop valid-FK direct INSERT independently of normal app/foreign-role denials, require original event/batch attribution sums to equal true original event mutation within authorized transaction boundaries, preserve legitimate multiple batch inserts before transaction commit, exact batch/stock conservation, and original immutable ledger. Mere `REVOKE INSERT` risks breaking the legitimate trigger; mere tenant RLS or FK checks already passed the forged row and do not suffice. Test both existing original RESERVE, HANDOVER, RELEASE and recorded/physical refund, same-lot races, supplier concurrency and failed transaction rollback. Agent5 must independently rerun the exact newly frozen A00 SHA after fix.

### Other unchanged holds

- Original ACTIVE G16 warranty old/replacement serial, restricted original G10 money/credit/refund/COGS and signed original/replacement EMI single positive atomic transaction across PostgreSQL principal boundary remain **P0**. Current preflight is deliberately `postingAllowed:false`.
- A00's original 110+9 QA-only schema does not contain the unmerged G10 exchange allocation/refund link relations used in Agent6's hypothetical 110+13 disposable tests. Do not claim those G10 tables are production-ready or present.
- Original registered migrations 87 untouched; installation-specific deployed history, forward admission, authorized rollback and RLS grants remain open. No live production SQL applied.
- Prior Agent5 Chromium, Android/device/operator, encrypted DB+private-media recovery and full integrated POS checkout certification do not become final just because scoped PG18 tests pass. Final source freeze and independent full final matrix still required.

**Final Agent5 QA disposition on A00 `8988582e...`: INTERIM NO-GO — PHARMACY P0 SECURITY FAIL.** Keep main/production/flags unchanged. A00 integration and SQL admission only after qualified genuine fix with the permanent failing test, then final SHA-specific acceptance.
