# REST-09C/E — Restaurant Prepared Ingredient Consumption Candidate

**Date:** 2026-12-14 (Asia/Dhaka). **Owner:** A11, A00/A01/A02 shared-writer coordination.  
**Branch:** `task/rest09c-kitchen-consumption-writer-20261214`  
**Base Main:** `bdf041817fb6d13c0186326f762dc1b2675ee16a`.  
**Release decision:** **HOLD** — source is experimental and has NOT been merged to Main or deployed.

## Implemented in isolated task branch

- SQL343 immutable source tables: preparation batches, portions, per-ingredient movement/cost linkage, prepared-food dispositions; tenant FORCE RLS, app SELECT-only, no UPDATE/DELETE, exact physical/source FKs.
- SQL344 append-only preparation intent, narrow G16 `OUT` marker and surgical COGS source predicate patched onto the **existing SQL202 + SQL206 historical COGS trigger**, never copied from the obsolete SQL055 version. No ordinary app stock UPDATE privileges.
- SQL345 Owner-only restricted PostgreSQL `restaurant_post_prepared_ingredients` transaction with an independent `restaurant_ingredient_posting_authority.enabled=false` switch; G16 ACTIVE, exact SALEABLE Location, original immutable KOT, published Recipe components, partial-portion cumulative checks, stock/reservation/transit conservation, verified original PO/receipt or approved opening, source-linked location/global deduction, cost evidence and rollback on failure.
- SQL denies Pharmacy products, active variants, packs and bundle components from this restricted raw-ingredient path. Recognizes exact physical KG/G/L/ML unit base quantities rather than coercing to invoice-line PCS.
- Exact same-request replay does not deduct twice; altered payload/digest or missing linked source is rejected; each linked ingredient is verified, not just one valid item. Opening or original purchase provenance references are independently checked against the evidence rather than trusting a nonempty array.
- Owner-only `POST /api/shops/:shopId/restaurant/tickets/:ticketId/prepared`, with strict input, session/role checks and an independent HTTP feature flag default OFF. `SENT_TO_KITCHEN -> READY` on recipe-KOT requires full recorded portion consumption. Checkout guard remains unchanged.
- Migration manifest includes 343/344/345 in order; no historical file/checksum changed.

## Verification — isolated local PG18 only

| Test | Result | What was actually verified |
| --- | --- | --- |
| REST09B pure planner | 8/8 PASS | Partial portions, exact unit aggregates, immutable KOT and recipe tamper checks |
| REST09C source-schema PG18 | 13/13 PASS | FORCE RLS, tenant split, immutable history, no ordinary app insert |
| REST09E predecessor/schema PG18 | 15/15 PASS | Actual historical SQL202 function and SQL206 patch plus new SQL343–345; compatible source text, app permissions and default OFF |
| REST09E prepared transaction PG18 | **29/29 PASS** | Physical/G16 and valuation source transaction, exact replay, fractional preparation, forged opening provenance, COGS failure atomic rollback, overconsumption, authority OFF |
| Focused Node 22.23.2 TypeScript parse | 4 files PASS | `--experimental-transform-types --check`; **not full tsc** |

**Important limitation:** The 29 prepared-transaction cases use an **isolated test-double** for the historical COGS AFTER INSERT trigger. Further direct historical-trigger execution was attempted in a disposable partial-schema fixture but was blocked by missing cross-module tables (first `branch_transfer_events`). This does **not** establish a defect in the source nor a PASS for production integrated posting. The incomplete exploratory harness was withdrawn from the branch, and the full-schema historical-trigger E2E remains a release blocker. The 15 predecessor tests verify the real SQL202/206 function bodies accept the surgical patch and retain existing guards, but **do not execute real source-integrated kitchen-to-COGS posting with all 345 canonical migrations and actual shop RLS roles**. Do not call these tests a successful Production finance or merchant UAT.

All PG18 databases were in disposable `--network none` Postgres 18 containers removed after each test, with no Production PostgreSQL access. No live Stock, GL, Refund or existing 32,777 medicine references were mutated.

## Release blockers — not completed

1. **GL/WIP journal:** Posting to physical stock/valuation events is not an actual verified General Ledger expense. Design the original ingredient Inventory Asset -> Food WIP/COGS recognized at approved preparation/food-sale point and exact immutable source journals; certify balance with A01. Existing GL269 is PCS invoice-line SALE only and cannot be used as generic KG/ML source.
2. **Prepared food waste/reversal:** `restaurant_preparation_dispositions` exists but authenticated disposition transitions, physical recovery evidence, GL WIP -> Waste and approved correction are not implemented. A customer refund/void must not silently restock previously cooked ingredients.
3. **Refund/Void reconciliation:** Properly match original Restaurant Ticket↔Invoice, original payment/refund event, prepared portion cost and journal reversals; handle partial return and unsupported cases by rejecting instead of inventing amounts.
4. **Real production predecessor & full integration QA:** Run exact source full migrated PG18, authenticated POST HTTP E2E, concurrent receipts, two shop isolation, shortage and injected transaction failure with the actual SQL202/206 trigger, original inventory source, journal receipts, and full project TypeScript/Web/API build. Current local repo checkout is unrelated/stale and is 669 commits behind the then-reviewed Main; do not mistake isolated source tests for whole-app build.
5. **Production deployment and live acceptance:** Reviewed exact-source Main merge, migration preflight/backup, no G16/Pharmacy regression, health and smoke checks, then rollout with fail-closed feature flags. No merchant opt-in/production stock movement is authorized by this candidate.

**Release policy:** Keep `OZZYL_RESTAURANT_PREPARED_WRITER_ENABLED` OFF; independent database authority stays OFF. Keep original REST08 `RESTAURANT_INGREDIENT_POSTING_NOT_READY` canonical /bills protection on. No Main merge or Production deploy is claimed here.
