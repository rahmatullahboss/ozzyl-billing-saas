# A00 — G16 exact historical COGS routine transition and current refund recovery

2026-11-28. Tested clean source SHA `e797ebb485c7bf2958beea40e2f3823b44e8445b`. QA-only source changes, no runtime or migration SQL edits.

## Exact frozen PG18 receipts

| Case | Result | Duration ms |
|---|---|---:|
| G16_IMMEDIATE_REFUND_COST_SUCCESSOR | PASS | 30569 |
| G16_HISTORICAL_SALVAGE_COST_TRANSITION | PASS | 30794 |
| G16_TRACKED_PAID_MIXED_NONSTOCK_OPEN_RESTORE (existing default regression) | PASS | 29407 |

Related source/custody/frozen contract 12/12 PASS. Commands: `A00_FROZEN_231_QA=YES NODE_ENV=test node scripts/a00-v1-231-frozen-source-acceptance.mjs --sha=e797ebb485c7bf2958beea40e2f3823b44e8445b --phase=core --case=<case>`. All three real source receipts and disposable cleanup verified, exit 0.

Positive successor: authentic original GRN 13 PCS/1300 minor asset, actual intact pack sale -2 PCS/200 minor COGS, authenticated immediate refund +2 PCS/200 cost and same-key replay. Original 13 PCS, 1300 asset, unknown=0 restored; original subsequent tracked mixed return, pack OPEN and salvage still PASS.

Negative historical transition: original 231 catalog in uniquely isolated PG18, exact reviewed predecessor 189 function from `sql/candidates/agent_c_g16_supplier_return_wac_UNNUMBERED.sql` (SHA256 543b53f296a7021f22fb98c503712c8b90a368b2b150ea0eefcc57befd84823d) briefly installed for genuine authenticated immediate refund after known-cost original tracked damaged return. The original current routine definition, OID, owner and ACL were saved, verified, and restored unchanged before attempting salvage. The refund produced a real immutable COGS event with NULL cost and positive unknown quantity, not direct valuation DML. Original negative fixture required HTTP 409 `G16_NONSTOCK_SALVAGE_COST_UNPROVEN`, no changed financial/stock/cost counters or facts/valuation, no denied idempotency row and unchanged SALVAGE_PENDING. This is isolated **routine-transition** evidence; it is not a full actual historic-installation migration from a source-pinned historical app and schema. No excluded alternative was admitted; historical routine temporarily replayed only in the disposable fixture. No production SQL or customer data touched.

Initial experimental runs failed due to invalid refund idempotency key format, source-anchor spacing, and altered embedded SQL string checksum. Fixed test harness only; these failures are not counted PASS. Exact pinned source SHA verification and subsequent clean runs passed.

The expanded frozen runner has core 15 cases, security 4, independent 1. Previous 18/18 case evidence at 7ff835ce is reusable for unchanged runtime/SQL; the modified tracked wrapper default and two new cases were rerun at e797ebb4. This is risk-based combined evidence, not a single new full 20-case invocation or independent whole-product acceptance.

Remaining release HOLD: owner actual installation census and admission, excluded candidate semantic reconciliation (this new evidence closes the specific old-vs-current cost/rollback scenario only), full independent final V1 signoff, physical Android merchant scanner/printer and signed release. Production stays untouched.
