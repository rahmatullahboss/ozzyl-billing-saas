# REST-09F — Catalog Menu Product ID → Ticket/KOT link (15 December 2026)

**Scope:** Restaurant Ticket/KOT's former free-text-only add-item form did not attach a catalog Product ID. This prevented published ingredient recipes and COGS from consistently matching the newly entered ticket item. This patch changes only the Restaurant menu lookup and UI ticket item creation path; no SQL migration or new stock/financial writer.

## Implemented
- Authenticated GET `/api/shops/:shopId/restaurant/menu-catalog?search=...&limit=50`, inside the existing Restaurant Shop & Session guard, tenant-scoped `scopedTx(readOnly)`. SQL selects **active, non-stock-tracked, positive-price** catalog products and **published Recipe mapping indicator**. Search parameter is bounded, parameterized and the result is bounded to 100 plus a hasMore indicator. No ingredient cost or stock asset is exposed.
- Restaurant Ticket form now defaults to a searchable **Catalog Menu Product** selector, displaying price and mapped/unmapped Recipe. Published Recipe is required to select a prepared-food item when Recipe mode is enabled. The exact Product ID is submitted to the existing `POST .../tickets/:ticketId/items`; a server receipt must echo the Product ID/name/qty before the UI considers it saved.
- A clearly separated **Custom / unlinked item** selection preserves legacy manual-ticket use with an explicit explanation: Custom tickets cannot acquire a prepared ingredient/GL lineage and cannot be treated as prepared foods. The server's original KOT, billing, GL, invoice and Refund proof gates remain unchanged.
- The selection is safe across shop changes and cannot silently convert an unknown Catalog response into a linked product. A product mapping that is missing, invalid or outside an explicitly searched page cannot be auto-attested as prepared.
- This does not authorize automatic stock deduction, create a new invoice or confirm external refund settlement.

## Local pcare QA evidence
1. `npm ci` and `npm run typecheck` PASS.
2. `npm run build` full Web+API+TypeScript PASS; no Dockerfile/package-lock change.
3. `node --import tsx --test tests/restaurant-menu-catalog.test.ts`: **3/3 PASS**, tenancy-bounded parameterized read-only SQL, valid mapped/unmapped row interpretation, invalid value/input fail-closed.
4. `npx playwright test --config browser-tests/rest09f-menu.config.ts`: **5/5 PASS** in real Chromium at 375px. Catalog-linked menu submission preserves Product ID, unmapped recipe cannot be selected, manual choice is explicit, malformed API response stops a linked mutation, bounded menu Search works.
5. Existing REST09D real Fastify+PG18 regression script extended with a new synthetic Owner Catalog → Ticket → Kitchen KOT lineage assertion. Two attempts to start disposable PostgreSQL18 failed due local Docker run timeout / container not ready; **that new live-PG HTTP assertion is NOT certified**. The existing REST09D 335-migration and recorded-only Refund acceptance from the previous release is source-unchanged and is not relabeled as a new PASS.
6. Read-only Production capability check: original image `ozzyl-billing:rest09d-9fc5db-20261215` Healthy; installed SQL335, no enabled Restaurant Shops or live Restaurant tickets. DB ordinary app SELECT privileges on `catalog_products` and `restaurant_recipe_current` both TRUE; existing Shop Authority and RLS unchanged. Existing readiness endpoint HTTP 200. No production-data mutation.
7. Release must be **app image-only**, exact merged Main SHA, no SQL migration, no changed Finance flags, no modified Postgres Compose. Verify anonymous menu access denied, app healthy, schema 335 and no enabled Shop financial authorities after deployment. Report exact result separately.

**Real merchant UAT remains dependent on a genuine restaurant owner setting up the Shop, Menu Catalog, Recipe, G16 and source-verified ingredient stock, and performing a bona fide ticket/bill/refund. Never create fabricated Production financial data or claim actual payout.**
