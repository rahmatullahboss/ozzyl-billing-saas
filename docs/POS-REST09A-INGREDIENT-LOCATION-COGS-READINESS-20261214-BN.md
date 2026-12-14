# REST-09A — Restaurant Ingredient Location & COGS Source Readiness
**Date:** 2026-12-14 (Asia/Dhaka). **Owner:** A00. **Branch:** `task/rest09-location-cogs-readiness-20261214`. **Base:** `origin/main` (latest reconciled before merge). **Goal:** prove the stored KOT ingredient demand can be sourced at a named G16 Location with traceable valuation, without creating any financial/stock movement.

## Existing source inspected
- REST08 immutable `restaurant_kitchen_dispatches.snapshot_json.ingredientEvidence` uses the pinned KOT-time Recipe version, not the mutable latest recipe.
- G16 canonical immediate-sale writer in SQL103 / `src/branch/g16-immediate-sale.ts` is a **PCS invoice-line product** writer. It requires `invoice_lines.product_id=stock_movements.product_id`, the exact current transaction and authenticated G16 branch/location, and cannot safely debit KG/ML recipe components linked to a different Menu Product.
- SQL055/202 COGS trigger records original purchase/opening source evidence; reusing direct `OUT` or forged Sale movement would not establish correct verified WAC or a reversible physical source. A refund of cooked food must never automatically put raw ingredients back into stock.

## Implemented REST-09A
- Two Owner-only, tenant-scoped GET endpoints:
  - `/api/shops/:shopId/restaurant/ingredient-locations` lists active SALEABLE locations in active branches.
  - `/api/shops/:shopId/restaurant/tickets/:ticketId/ingredient-readiness?sourceLocationId=<uuid>` derives location and source cost readiness from the **immutable KOT evidence only**.
- Both require existing signed session, active shop membership/subscription and Owner role, original Restaurant merchant opt-in plus independent server `OZZYL_RESTAURANT_INGREDIENT_READINESS_ENABLED` default OFF. GET rate-limits 20/minute and uses `REPEATABLE READ, READ ONLY` transaction and local `app.shop_id` for FORCE RLS. A cashier/outsider does not see acquisition/COGS values.
- The quote checks: original evidence SHA, KOT recipe completeness, active SALEABLE Location and active branch, G16 runtime/shop mode, current tracked ingredient unit, available physical minus reserved, all-location/global/transit/reservation conservation, original COGS source predicate shared with verified COGS coverage, `unknown_base=0` and exact valuation-version/on-hand parity.
- Quantities and WAC projection use integer `BigInt` only. Return separate per-ingredient and overall blockers, never silently assume an unverified opening acquisition cost is zero. A projected cost appears only if the original source is verifiable, location is sufficient and global stock reconciles. Format is *minor currency units*, not an authoritative posted GL expense.
- Always returns `canPost:false`, `verifiedStockPosted:false`, `verifiedCogsPosted:false`, `locationReservationMade:false`, `costIsProjectionOnly:true`, `stockIsSnapshotOnly:true`. This is an expiring conceptual snapshot, not a reservation. Existing REST08 canonical billing guard continues blocking any mapped Recipe item sold via Restaurant or normal POS checkout.
- Owner Restaurant UI shows a contextual Location selector and source-cost table under the immutable saved KOT; Cashier UI hides this panel. No button to commit stock or bypass the existing Billing safety guard.
- **No new SQL migration, no mutation to invoices, stock, locations, purchase, GL/COGS, refunds or recipe evidence**. Existing SQL340 and GL05-era migration history remain untouched.

## QA (disposable PostgreSQL 18; never Production writes)
- Original forward manifest migrate/checksum replay, REST01/03/04/05/06/07/08 positive and negative HTTP QA passes.
- New REST09A: OFF flag 503, anonymous 401, Cashier/foreign tenant 403, invalid Location 422, legacy KOT without Recipe evidence 409, tampered Recipe SHA 409.
- A synthetic real G16 inventory branch/SALEABLE Location shows correct KOT-v3 quantity even after Owner publishes Recipe-v4. Unclaimed reserved balance causes explicit `GLOBAL_STOCK_UNRECONCILED`; missing original source yields null cost projection. Existing owner-approved COGS opening evidence, reconciled Location and physical stocks produce a deterministic integer WAC projection. Location shortage nulls projection again.
- Even after synthetic G16 ACTIVE, current-source valuation known and available stock, recipe KG ingredient and lack of canonical recipe writer keep `canPost=false` with explicit `RECIPE_COMPONENT_UNIT_UNSUPPORTED` and `CANONICAL_RECIPE_WRITER_NOT_IMPLEMENTED`. No Invoice or Stock movement inserted by quote endpoint.
- Owner/Cashier desktop/mobile browser mock plus existing business/Pharmacy/Restaurant browser suite **8/8 PASS**; TypeScript **0 errors**; full Web/API production build PASS. The render shows Owner-only readiness; no browser request calls a stock/financial writer.
- Disposable PostgreSQL18: canonical 328/328 migration apply and checksum replay, REST01–REST09A synthetic integration PASS; no test touches live PostgreSQL. Preserves SQL340–342 original GL private-source migrations.

## Work remaining: REST-09B/C actual consumption
1. Choose cooking/portion-consumption point with multi-round KOT: e.g. actual Kitchen Prepared acknowledgment, rather than charging a customer or sending a printable KOT. Model unpaid/partially prepared/rejected orders.
2. Build an audited **restricted** PostgreSQL source writer that bridges immutable KOT ingredient, active G16 Location, exact units (PCS/g/ml), reservation/take, variant/batch sourcing and verified original cost, using one idempotent consumption identity and correct GL/COGS lineage. No generic `ozzyl_app` stock UPDATE and no fake invoice-line product.
3. Handle real wastage and cancellation: ingredients already cooked stay consumed; reclassify cost to waste/variance rather than restocking. Restock only after real physical recovery of safe ingredients with separately verified source and quantity. Financial refunds/partial credit must reconcile through the original refund ledger without a duplicate write.
4. Concurrency, restart/replay, shortage rollback and multi-shop isolation need PG18 tests before lifting the REST08 mapped-recipe checkout block. Physical printer/Android UAT also remains open.

**Production:** Read-only capability only. **Actual automatic ingredient deduction is not implemented.**

## Production release verified — 2026-12-14 (REST-09A)

- **Reviewed Main source** `dfbbd7189bacf0a9a4acde9c92fb09dbbca305a1`; exact healthy image `ozzyl-billing:rest09a-ingredient-readiness-20261214`, `/api/ready` returned `{"ok":true}`.
- Release preflight `REST09A_READINESS_PREFLIGHT_PASS`, apply `REST09A_READINESS_LIVE_VERIFIED`, `envExact:true`, `postgresUnchanged:true`, `financialRowsUnchanged:true`, `rollbackRequired:false`.
- First preflight rejected **before attempting Production activation** due to release script previous/new image identity inversion; corrected source committed and rebuilt, subsequent preflight/apply successful. No production runtime mutation in the rejected preflight.
- App-only overlay enables `OZZYL_RESTAURANT_INGREDIENT_READINESS_ENABLED=true`; historical SQL340–342 / 328 migration hashes untouched. Original PostgreSQL container preserved.
- Anonymous workspace, Restaurant and both new Owner-cost endpoints HTTP401. Original 32,777 BDMedData medicine references intact; **0 Restaurant Owner opt-ins, 0 published Recipes, 0 Kitchen KOT records and 0 queued Tickets**. No merchant financial or stock posting, no synthetic live shop activation.
- Owner-only cost estimate remains `canPost=false`; Recipe-based original `/bills` path remains fail-closed pending restricted consumption/GL/refund implementation.
