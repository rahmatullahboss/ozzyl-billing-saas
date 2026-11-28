# A00 — All 15 source-pinned 231 core QA cases executed individually

**Date:** 2026-11-28 (Asia/Dhaka).
**Source SHA:** `c7d4a10f7ec3ec827ab8b6d094e3970214ddb6d8` (GitHub Main at execution).
**Evidence scope:** each case was executed with `A00_FROZEN_231_QA=YES NODE_ENV=test` through the original source-pinned `scripts/a00-v1-231-frozen-source-acceptance.mjs` with `--sha=c7d4a10f7ec3ec827ab8b6d094e3970214ddb6d8 --phase=core --case=<ID>`. **Each individual command exited 0** with both `A00_FROZEN_231_CASE_PASS` and `A00_FROZEN_231_PHASE_PASS`, `sourcePinned:true`, `allTestsPassed:true`, and `customerDatabaseTouched:false`.

| # | Exact case ID | Result | Distinct source receipt / assertion |
|---|---|---|---|
| 1 | `G11_AUTH_27` | PASS | `A00_231_G11_FINANCE_COMPAT_AUTHENTICATED_27_PASS`; local Mailpit SMTP/HTTP-ready proof |
| 2 | `G12_SESSION_18` | PASS | `A00_V1_231_G12_ALL_ORIGINAL_18_ACCEPTANCE_PASS` |
| 3 | `G13_ORIGINAL_RECONCILIATION` | PASS | `A00_V1_231_G13_FULL_ORIGINAL_RECONCILIATION_PASS` |
| 4 | `G16_ORIGINAL_FULL_11` | PASS | `originalAuthenticatedCases:11`; original sealed/loose full returns |
| 5 | `G16_ORIGINAL_PAID_PARTIAL_3` | PASS | `actualG16Cases:3`; tracked paid partial physical COGS; legacy stock adjust denied |
| 6 | `G16_HISTORICAL_UNKNOWN_COST` | PASS | Original cost not fabricated when historical source unknown; partial-return COGS safety |
| 7 | `G16_SEALED_CARTON_TRANSFER` | PASS | Three authenticated original sealed-carton transfer/return cases |
| 8 | `G16_IMMEDIATE_MIXED_SALVAGE` | PASS | Immediate mixed non-stock salvage source receipt and three authenticated original cases |
| 9 | `G16_EXACT_SERIAL_REPEATED_PARTIAL` | PASS | 14 original authenticated plus three additional scoped exact-serial repeated-partial/refund cases |
| 10 | `G16_TRACKED_NONSTOCK_DISPOSAL` | PASS | Original non-stock disposal; 14 original authenticated plus three scoped cases |
| 11 | `G16_IMMEDIATE_NONSTOCK_DISPOSAL` | PASS | Three original authenticated plus one scoped immediate disposal case |
| 12 | `G16_PHARMACY_ORIGINAL_COST_FEFO` | PASS | Eight original authenticated; original lot GRN `500` vs WAC `543` minor units; original COGS preserved |
| 13 | `G16_TRACKED_PAID_MIXED_NONSTOCK_OPEN_RESTORE` | PASS | Three authenticated cases; genuine tracked pack-open idempotency and source receipt |
| 14 | `G16_IMMEDIATE_REFUND_COST_SUCCESSOR` | PASS | Immediate refund-cost successor preserves original COGS provenance |
| 15 | `G16_HISTORICAL_SALVAGE_COST_TRANSITION` | PASS | Historical unknown-cost salvage transition rollback and original stock/COGS protection |

**Result of all 15 direct invocations: 15/15 PASS, 0 reported case failures.** The source runner prints `phaseComplete:false` for each individual `--case` invocation, by design. Do **not** fabricate a single `phaseComplete:true` full Core orchestration receipt; the 15 separate source-pinned runs establish each listed case result, not a simultaneous test run.

## Related prior same-day exact source security evidence

The prior GitHub Main `a1898ffb75558569fa6545298c119de0c28334e7` (before this report-only Main commit) independently completed four original **security** case wrappers in disposable PG18: Warranty cash/tenant/session epoch, deferred refund original transaction fence, claim-bound privileged cash-only tampering rollback, and Migration ACL/FORCE RLS/serial guards. The G11 independent case also produced `phaseComplete:true` **for its one-case independent phase**, with `finalIndependentAgent5Certified:false`. Full command/marker detail was recorded in `docs/coordination/tasks/A00-231-WARRANTY-SECURITY-AND-G11-INDEPENDENT-20261128.md`.

## Still blocking any Production release

This is a source-level technical QA record, **not** a migration/admission or final V1 certification. Historical registered migration ledger is **87**, of which the observed local canonical production installation has **72 installed**. All **144 proposed forward SQL entries** remain **review-only / NOT_ADMITTED**. The owner has not attested all Billing installations/offline environments; therefore `npm run release:v1:admission:check` continues to exit `2` for `INSTALLATION_CENSUS_NOT_ATTESTED` and `NOT_ALL_INSTALLATIONS_INSPECTED`. Separate full independent Agent 5 final certification, physical Android10 scanner and POS printer UAT, production Android keystore, approved deployment and live smoke remain required.

No live database SQL, finance/stock operation, external payout, provider messaging, registered migration edit, application source change, production release or actual merchant hardware use occurred while running these cases. Each case reports disposable PG18 source testing and cleanup.
