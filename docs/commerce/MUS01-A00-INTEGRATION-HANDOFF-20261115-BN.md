# MUS-01 — A00 Integration Handoff (15 Nov 2026)

## Status
**Task branch implementation candidate; NOT merged, NOT deployed, NOT activated.**

- Repo: `rahmatullahboss/ozzyl-billing-saas`
- Issue: [#36](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/36)
- Branch: `task/mus01-catalog-selling-units-20261115`
- Starting reviewed `origin/main`: `a32fa4781cf326df990640a14c8e385f0897c852`
- Pure helper source: `task/complete-multi-unit-selling-20261115`, original foundation `f19ec8f8767645dc481276794d9c5df4859f94eb`.
- A00 is the **sole migration-number, shared writer, integration and release owner**.

## Implemented (MUS-01 scope)
1. `shared/selling-units.ts` and its foundation tests reused rather than reimplemented.
2. `src/retail/selling-unit-schema.ts`: strict exact-string money/factor/threshold, bounded labels, optional parent/code/barcode, immutable identity update + optimistic version and reason.
3. `src/retail/selling-unit-repository.ts`: tenant-scoped reads and owner-only price mutations; owner active membership/subscription revalidated in a PostgreSQL transaction; locks product and profile rows in deterministic order; retains default legacy unit and rejects invalid parent/cycle/fraction/ratio; writes audit events.
4. `src/retail/catalog-routes.ts`: authenticated existing Fastify catalog routes:
   - `GET /api/shops/:shopId/retail/products/:productId/selling-units` (owner and cashier; cashier wholesale amount hidden)
   - `POST /api/shops/:shopId/retail/products/:productId/selling-units` (owner)
   - `PATCH /api/shops/:shopId/retail/products/:productId/selling-units/:unitId` (owner, optimistic version/reason, archive by `active:false`; no hard DELETE of historical unit)
   - `GET /api/shops/:shopId/retail/products/:productId/selling-units/:unitId/history` (owner)
5. `web/retail/ProductSellingUnitsEditor.tsx` + CSS: compact nested unit editor within `web/StoreTools.tsx` product edit form; default locked, retail/wholesale, barcode, parent, activation and immutable price history.
   - **Gate OFF by default**: `VITE_ENABLE_MUS01_SELLING_UNITS==='true'`, only A00 should enable after numbered SQL, integrated checkout and release checks.
6. Additive forward-only SQL candidate: `docs/commerce/UNNUMBERED_MUS01_selling_unit_catalog.sql`.
   - `product_selling_units`, `product_selling_unit_versions`, `product_selling_unit_price_events`.
   - `(shop_id,product_id)` foreign key, same-product parent composite FK.
   - Unique default per product, unit code, shop-wide raw barcode and normalized GTIN14.
   - `BIGINT` exact minor money/factor, `NUMERIC(12,3)` exact threshold.
   - ENABLE/FORCE RLS on all new tenant tables, least-privilege DML; history SQL UPDATE/DELETE denied by grants and immutable triggers; no hard profile DELETE.
   - Legacy backfill uses existing `unit_code`, `unit_price_minor` and canonical `UNIT_SCALE`; trigger syncs default unit for new/edited legacy catalog rows. **No invoice-line rewriting or new stock movement.**
   - Barcode triggers coordinate against existing `product_barcode_aliases` and internal barcode space.
   - Idempotent candidate replay tested directly on isolated synthetic PG18 DB.

## Verification evidence (local isolated worktree and disposable localhost PG18)
- `npm run typecheck`: PASS after TS narrowing fix.
- `npx tsx --test tests/selling-units.test.ts tests/mus01-selling-unit-contract.test.ts`: **10/10 PASS**.
- `MUS01_PG18=1 node --import tsx scripts/mus01-pg18-qa.mjs`: **5/5 named gate groups PASS** on PG18.6, with real Fastify inject assertions and disposable database cleanup.
   - Existing **72 canonical migrations** applied cleanly in disposable database (central manifest unchanged).
   - Backfill two shops and posted invoice preservation (posted line fingerprint unchanged).
   - Candidate SQL forward + re-apply replay, default uniqueness and price history.
   - FORCE RLS all three tables, tenant A/B separation, denial of app-role history updates.
   - Anonymous, cashier, foreign-owner denial; owner create/update, optimistic stale rejection, wholesale privacy; nested carton, invalid parent, product/alias/GTIN barcode collision and cross-tenant reuse.
   - Changed legacy catalog price updates its default profile version and leaves posted invoice price untouched.
- Tests are **synthetic local QA evidence**, not production backups, live operations or end-to-end checkout certification.

## A00 handoff / HOLD
1. Reserve an available migration number **and only then** move the unnumbered SQL candidate into `sql/NNN_...`; add `src/migration-manifest.ts` in A00-owned integration. Rehearse with current migration ledger and actual production-copy data as applicable.
2. Coordinate `src/app.ts`, invoice writers, stock reservations/handovers/returns, scanner, barcode resolver, legacy response and Android print with **MUS-02**, and optional pack/bundle APIs with MUS-03/MUS-04. MUS-01 **does not activate selling alternate units at checkout**.
3. Re-test exact **combined** A00 SHA (affected API/TS/PG18/checkout/stock/scan/print); review original automatic backup and recovery evidence **only for production release**, per owner policy.
4. Keep `VITE_ENABLE_MUS01_SELLING_UNITS` OFF until numbered database migration and integrated checkout compatibility are verified. Do not enable smart-pack as a substitute.
5. Authorize and certify app-role grants, owner-price authority, change-history integrity and all dependent feature gates before shipping.
6. Keep commissions/discount/tax/posted invoices/stock accounting untouched in MUS-01. No live mutation was performed.

## Reproduce focused QA
```bash
npm run typecheck
npx tsx --test tests/selling-units.test.ts tests/mus01-selling-unit-contract.test.ts
MUS01_PG18=1 node --import tsx scripts/mus01-pg18-qa.mjs
```
The PG script refuses production, forces `127.0.0.1:55492`, creates a random `ozzyl_mus01_qa_` database and drops it after tests. It must never be pointed at a live DB.
