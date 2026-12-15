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

## REST-09F — Verified Production app-only release, 15 December 2026

**Status: `REST09F_PRODUCTION_LIVE_VERIFIED`**. [PR #176](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/176) merged into Main at `2fddbcab728ac48705555223c2e921aea6a9e79b`. New image `ozzyl-billing:rest09f-2fddbc-20261215` deployed on the Owner's authorized `pcare` using only the connected `$pos` connector; no Remote Desktop Commander.

- **Source-pinned code-only image** inherited the prior safe image `ozzyl-billing:rest09d-9fc5db-20261215` and its image security/metadata/environment. Only exact compiled Web + Fastify source artifacts were replaced; no numbered SQL migration, Finance writer, GL, App owner credential, backup, PostgreSQL or stock mutation. A separate concurrent Main change to an *unnumbered* GL QA SQL candidate was not copied into the production image.
- Guarded live release preserved **138 existing Compose overlays**, original mounts, environment, PostgreSQL container, readonly filesystem and financial/stock row counts. Added a single image-only Compose overlay. After cutover, app Health and direct `/api/ready` PASS.
- Independent Production readback: image SHA label exact, **PostgreSQL 335/335**, **0 enabled Restaurant Shops**, **0 Restaurant Tickets**, **0 Activation State/Event**, **0 enabled Prepared/Refund merchant authorities**. The new anonymous Menu endpoint and Owner Activation API reject unauthenticated access. No rollback required.
- Previously verified paired encrypted R2 Database+Private Media backup/restore freshness remains intact. This source-only deployment did not reapply migrations, run a new Backup Restore or grant any new production finance permission.
- Local targeted QA: **3/3** catalog contract tests, **5/5** real Chromium 375px ticket UI, TypeScript and complete Web/API build PASS. An additional real Fastify/PG18 Merchant Catalog→Ticket→Kitchen test was *not* certified because disposable PG18 Docker initialization repeatedly timed out; this affects that new test only and must not be mislabeled as PASS.
- The Release is **feature source/UI LIVE**, not genuine Merchant UAT. No opted-in Restaurant Shop or live KOT exists in Production, so actual Merchant KOT→Ingredient Posting→Canonical Bill→Recorded-only Refund remains unexercised with real merchant data. Keep Owner-only opt-in, original source gates, GL parity, and no physical cash/bank settlement claim.

**Release receipt:** private PKR host `/data/pos/ozzyl-billing-production/logs/rest09f-2fdd-release-20261215.log`. For app-only rollback use the previous pinned REST-09D Compose image without modifying schema or financial data.
