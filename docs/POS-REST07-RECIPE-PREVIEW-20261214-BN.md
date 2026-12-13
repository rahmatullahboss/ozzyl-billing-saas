# REST-07 — Restaurant Recipe → Ingredient Mapping and Advisory Stock Preview

Date: 2026-12-14 (Asia/Dhaka). Owner A00. Branch: task/rest07-restaurant-recipe-inventory-20261214. Reviewed source base: origin/main e506a4fddf6f33999323894086cd63347a33ca10; prior running HR338 image e6428df6be2870fc101232869a2b35df60dcf9ea. Exact source/deployment receipt will be appended only when verified.

## Implemented
- Additive SQL339 defines three separate, shop-scoped FORCE RLS tables for immutable recipe versions, ingredient-component snapshots, and the CAS-published current version. References original catalog_products with composite shop foreign keys. Original menu product must be ACTIVE and NOT stock-tracked, avoiding double-debit risk. Ingredients must be active tracked product records. 1–30 distinct ingredients per menu, cannot use menu itself as an ingredient.
- Existing quantity units (PCS, KG, G, L, ML, M, CM) are parsed via shared/quantity-units.ts; exact integer base units (PCS/g/ml/mm) are persisted. No floating-point stock updates. Owner-only publish is rechecked inside SQL326 shop-authorized transaction; initial publish protected by per-menu advisory lock, subsequent publish uses revision compare-and-swap; immutable old recipes are never overwritten. DB role cannot UPDATE/DELETE recipe evidence.
- New Restaurant GET /recipes, GET /recipes/:menuProductId, Owner-only POST /recipes and GET /tickets/:ticketId/ingredient-preview, using original signed session, active membership, shop opt-in and read-only scopedTx. Separate OZZYL_RESTAURANT_RECIPE_ENABLED environment flag defaults OFF unless explicitly released.
- Owner's Restaurant workspace reuses the existing Product Catalog list for menu/ingredient dropdowns and permits new immutable recipe versions. Ticket view shows exact ingredient aggregate demand, current global physical-minus-reserved inventory, missing menu recipes and a clear insufficiency warning. Read-only quote is marked advisoryOnly=true, stockPostingEnabled=false and locationAllocationVerified=false. It is neither a reservation nor a historical consumed-cost claim. Already closed BILLED/VOIDED/CANCELLED tickets are explicitly denied to prevent misrepresenting the current recipe as historical consumption.
- Existing Mixed Bundle sales recipes are a DIFFERENT domain; they were not reused as food recipe depletion. No Kitchen Queue, Invoice, Payment, pharmacy, supplier, warehouse, G16 location, COGS or stock movement write added or modified.

## Verified QA
- Isolated real PostgreSQL18 canonical migration apply/replay 325/325 PASS (source had 324). REST01 Floor/Ticket, SQL326 Owner activation, SQL329 immediate canonical Bill and SQL330 Kitchen Queue regressions PASS.
- Owner-only / Cashier denial, cross-shop isolation, server flag OFF, stale revision, duplicate/self-ingredient rejection, forbidden sub-base precision, exact 0.250 KG × 2 = 500 g and 0.020 L × 2 = 40 ml demand, current-version vs immutable old-version, two simultaneous publish requests (one success, one HTTP409), no stock movement creation PASS.
- Browser mocked Owner Recipe mapping + ticket preview and all business/Pharmacy/Restaurant screens 7/7 PASS. TypeScript and full production Web/API build PASS.

## Explicit open work
- Real Stock posting is NOT enabled by this change. Requires verified same canonical financial/stock transaction, trusted recipe identity/version from actual Invoice lines, debit from correct G16 location with existing stock-movement and COGS writer, exact idempotency, shortage rollback, refund/void compensating movements and explicit waste accounting.
- Current global stock-minus-reserved figures can differ by branch/batch and are intentionally labelled advisory, not available-to-sell guarantee. Recipe changes after a historical sale do not reconstruct historical consumption. No merchant Owner activation automatically changes.
- Physical KOT printing, Android native APK distribution and real merchant UAT remain separately pending.

Production status: pending guarded release.