# Agent 5 — Independent Ozzyl Billing V1 QA v0.5: A00 Pharmacy races, source permissions, CASH and browser

**Date:** 2026-11-24 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Exact independently exercised tracked A00 SHA:** `0097c37c9756d04fc1d950f85edd27a6becd1c0d`  
**Integration ref:** `integration/a00-final-complete-20261122`  
**Disposition:** **INTERIM NO-GO. THIS IS NOT THE FINAL FROZEN-SHA CERTIFICATE.**

## Source-first differential review

Relative to independently tested A00 `de25b91e...` (v0.4), newer A00 commits `793b108d`, `8adf469e`, `0097c37c` primarily admit **test-only** original Pharmacy RESERVE-vs-DISPATCH race and correct an origin-recovery permission **test expectation**; they add Agent4/A5/migration handoff reports. A00 still holds ACTIVE G16 original warranty/serial vs restricted original G10 money transaction. Current original G16 preflight explicitly returns `advisoryOnly:true, postingAllowed:false` with reason `G10_ACTIVE_LOCATION_WRITER_PENDING`. No claim of positive ACTIVE warranty exchange posting is supported.

Agent5 opened local clean A00 worktree `/data/pos/ozzyl-a00-qualified-integration-20261124-gpt6`, verified `git rev-parse HEAD` = `0097c37c...`, and checked remote branch's same SHA before recording this report. A00 owns any further merges and the final freeze. All tests below are **actual independent Agent5 executions on this pinned source**, not copied Agent4/Agent6 self-reports.

## Executed tests and precise scope

| Real command / test | Result | Evidence limitations |
| --- | --- | --- |
| `node --import tsx --test tests/showroom-emi-exchange.test.ts tests/exchange-emi-receipt-proof.test.ts tests/agent06-exchange-atomic-workflow.test.ts tests/agent06-exchange-financial-classification.test.ts tests/agent06-exchange-partial-settlement.test.ts tests/agent06-exchange-preflight.test.ts tests/g16-warranty-exact-unit-preflight.test.ts` | **53/53 PASS, exit 0, 0 fail/skip** | Unit/mocked G10/EMI exchange and G16 read-only preflight, not actual ACTIVE POST. |
| `npm run typecheck` | **PASS, exit 0** | TypeScript on exact source. |
| `env A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55862 node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts` | **110/110 cryptographically pinned QA candidate SQL PASS; 87/87 historical migration ledger unchanged** | Disposable `postgres:18-alpine` only, NOT_ADMITTED. |
| Agent5 custom `node --input-type=module -e` using original `sql/candidates/` files, `pg`, transaction | **9/9 additional overlay scripts PASS** (Agent1 custody; Agent3 original CASH; Agent4 five Pharmacy; Agent3 immediate CASH; A00 restrictive legacy drawer ACL). `schema_migrations=87`. Original canonical drawer remains app-callable; unused drawer definer app/correction denied, direct app-role call SQLSTATE `42501`. | Purely QA schema, no installed live migrations. |
| Authenticated original Pharmacy Fastify/PG18 `scripts/a00-g16-pharmacy-location-http-qa.ts` with Agent4 posting/return/recall/FEFO/expiry/units/supplier claims + `AGENT4_PHARMACY_RESERVE_DISPATCH_RACE_QA=YES` | **32/32 PASS, exit 0**. New original same-lot race case has three genuine simultaneous rounds **reservation,reservation,reservation**, and one **deliberately ordered** dispatch-first control **dispatch**; exact claims/physical location/stock/COGS conservation, original replay and denied competing source. | The dispatch-first case was NOT a genuine simultaneous race. Not an actual browser checkout/dispatch conflict. |
| Authenticated original whole-lot Pharmacy Fastify/PG18 with `A00_PHARMACY_WHOLE_LOT_TRANSFER_QA=YES`, loss/quarantine/supplier/damage/held and `AGENT_D_ORIGIN_RECOVERY_QA=YES` | **19/19 PASS, exit 0**. Original role behavior: source-only cashier can read ordinary detail; neither-grant cashier receives `403`; source-only origin recovery retains only reverse options. Original stock/loss/supplier AP/COGS still consistent. | Tests use synthetic batch/operator evidence; actual licensed physical operator not certified. |
| `env A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55862 node --import tsx scripts/a00-g16-cash-http-qa.ts` | **6/6 PASS, exit 0** original restricted drawer open/adjust/settlement/close, replay, owner/foreign/cashier denies. | Source refund first seeded synthetically, not a whole original browser sale. |
| `env AGENT3_IMMEDIATE_DISPOSABLE_QA=YES G16_QA_PORT=55862 node --import tsx scripts/agent3-immediate-cash-method-pg18-qa.ts` | **PASS, exit 0, five PASS evidence lines**. Includes genuine synthetic original mixed CASH/BANK checkout, original recorded refund vs explicit physical CASH payout, exact drawer/shift/role/replay; CASH→Mobile and BANK→CASH method correction and no phantom provider settlement. | Synthetic internal money and cash drawer, not actual bank settlement or merchant real cash witness. |
| `npx playwright test --config browser-tests/emi-customer.config.ts` | **Chromium 6/6 PASS**, responsive EMI dashboard and signed correction review. | Browser harness, not real backend EMI posting. |
| `npm run test:e2e:g16-origin-recovery` | **Chromium 3/3 PASS**, source-only and destination-only cashier controls. | Browser UI/harness, not physical device. |
| `npm run test:e2e:pharmacy-relocation` | **Chromium 1/1 PASS**, held-lot relocation UI. | Simulated API. |
| `npm run test:e2e:retail-custody` | **Chromium 4/4 PASS**, serial pack custody/salvage verification. | Simulated API. |
| `npm run test:e2e:warranty-exchange` | **Chromium script PASS**, 390px receipt recovery, ACTIVE read-only EMI/serial preview and zero ACTIVE POST. | Read-only/preview is deliberately not active exchange posting. |
| `npm run test:e2e:pharmacy-print` | **28/28 thermal Chromium template renderings, 16/16 A4/A5 page layouts, BN/EN digital PDF PASS**, exit 0. | Script reports `device:false`; no signed Android/real printer/USB/Bluetooth auto-cut. |

### Test environment

One Agent5-only new `postgres:18-alpine` container `ozzyl-agent5-race-55862` used localhost `127.0.0.1:55862/g16qa`, synthetic tenant/customer/lot/receipt data only. Original 87 migration ledger preserved. Container stopped and removed (`--rm`) after the last PG18 test. No production credentials, DB writes, existing Agent container stop, main merge, runtime flag activation, Android packaging, or migration admission.

### Reassessment of earlier findings

- **Previous origin-recovery discrepancy** (v0.3 expected 403 while cashier still had source grant): A00 updated the fixture to first verify source-only `GET 200`, then revoke **both** grants to verify `GET 403`, then restore source-only grant to test reverse recovery `200`. Agent5 reran exact source on PG18, included in new **19/19 PASS**. This specific mismatched expected-status observation is **resolved as test-policy alignment**, not evidence of weaker authorization.
- **Previous combined optional flag fixture collision** `branch_memberships_pkey 23505`: The old all-flags-in-one-invocation test was not repaired or rerun; the Agent4 claim/race and A00 whole-lot workflows ran **separately** to avoid double fixture insertion. Leave the combined harness composition issue explicitly open; do not count the unexecuted combined all-flags mode as passing.
- Independent 110+9 schema/ACL and original positive/negative CASH were rerun against `0097c37c`, superseding earlier v0.3 exact-SHA scoped results. v0.4 G10 same transaction PostgreSQL `xmin` semantics still stand as prior separate synthetic evidence.
- No new Android sync or hardware release evidence. Previously observed missing generated `android/app/src/main/assets/capacitor.config.json` in an unprepared QA checkout remains a **local release-preflight failure**, not proof that generating the asset or signing an APK is impossible.

## Release blockers

**P0 — NO-GO:** The original ACTIVE G16 warranty claim handback and replacement exact serial/location movement must atomically commit with original authorized G10 collection, internal credit/refund, original COGS, invoice/source payment and signed old/replacement EMI history through authentic PostgreSQL 18 across writer-role boundaries. The production-facing ACTIVE preflight still explicitly forbids posting. A successful unit/preview/Chromium/DDL rehearsal does not certify this transaction.

**Migration admission — HOLD:** 110 pinned candidates + 9 overlays are unnumbered/NOT_ADMITTED. Read-only installed-ledger report from Agent6 is limited to one observed production installation at 72/87, 15 pending; not independently checked across every installation. A00/Agent6 must approve all installed histories, forward-only numbers/owner, grant/RLS, dependency order and rollback before any live SQL.

**Other independent final evidence — HOLD:** Complete POS checkout/return/payment and integrated G16 serial/G10 Finance/Pharmacy actual browser-to-Fastify-to-PostgreSQL on one frozen final SHA; authenticated full physical payout and recognized provider evidence; all roles/tenant negative flows; actual operator medicine inspection; signed Android APK, camera/USB/Bluetooth auto-cut test; applicable scheduled encrypted DB+private-media backup receipt and independent recovery/rollback.

**Current decision: INTERIM INDEPENDENT NO-GO.** Do not admit QA SQL, merge unfinished functionality to main, deploy, enable ACTIVE posting or issue a final GO. A00 must explicitly freeze a stable final combined SHA and admit the approved dependency graph, then Agent5 must independently rerun the complete acceptance matrix and issue a *new final SHA-specific* certificate.