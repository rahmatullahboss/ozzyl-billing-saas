# Agent 05 — Catalog & Inventory G02/G07/G08 handoff
Date: 2026-11-11. Repository: rahmatullahboss/ozzyl-billing-saas.
Base: origin/main 627fd769ecb8ea3c61c8daa5fb00175e4c4591f0.
Isolated branch: task/agent05-g02-g07-g08-20261111.
Status words: implemented source != PG QA != in main != live.

## Scope / ownership
This branch owns G02 and G07/G08 inventory acceptance, with regression-only G01/G05 work. Pharmacy batch/expiry belongs to Agent 11. Fastify/PostgreSQL 18, one React/Vite Web and Capacitor Android shell must be reused. Never implement a second purchasing, refund, stock, scanner or checkout engine. Main and production remain unchanged.

## Source reuse map
- Catalog and stock: web/StoreTools.tsx, src/app.ts, src/stock.ts, src/stock-repository.ts, shared/quantity-units.ts.
- Purchase, receiving and AP: web/retail/SupplierPurchases.tsx, src/retail/purchase-routes.ts, src/retail/purchase-schema.ts, shared/purchase-pack-conversion.ts, shared/purchase-receiving-quantity.ts, SQL 030/032/033/035/039.
- Unit/CSV: web/retail/ProductCsvImport.tsx, src/retail/catalog-import-*, SQL 029.
- Barcode/QR: web/StockLabels.tsx, src/labels.ts; existing product barcode and existing Android native sharing/scan adapter.
- SKU uniqueness: SQL 028 applies a shop-normalized nonblank SKU unique index.
- Current catalog_products physical stock_on_hand and reserved_pieces are independent; available is stock_on_hand - reserved_pieces. Ordered, delivered and counted quantities must never silently become available physical stock.

## Completed vs open
G01: Core supplier register, draft/confirmation, atomic idempotent partial receipts, payable, recorded supplier partial settlement and paid/credited return already exist. The existing APIs and tests were reused; no duplicate module. Owner device/UAT and entire-system QA are open.
G02: Pure exact pack/quantity conversion implemented in main. Purchase order line persists sale unit and immutable base_units_per_pack, package label and quantity; receiving uses saved factor, product row locks, ordered cap and stock movements; partial receipt and cost rounding QA passed. Broader original-sale/partial-refund historical-unit adversarial acceptance and real merchant UAT remain open. Never assume cross-dimension interchangeability.
G05: Existing unit-aware KG/L/PCS and legacy CSV API tested, source not rewritten; actual merchant CSV and hardware UAT remain open.
G07: NOW phase-0 immutable pure planning contract and six unit tests. It computes counted-vs-observed variance in integer base units, distinguishes MATCH/SHRINKAGE/SURPLUS, reserves never become physical available, stale stock revision/ABA rejected, variance reason required. No database schema, submit/approve/reject workflow, atomic posting, API or Web UI yet; NOT live.
G08: NOW phase-0 normalized size/color + SKU variant identity and immutable historical quantity snapshot, four unit tests. No variant table, SKU/barcode runtime allocation, variant-level stock, return API or UI yet; NOT live.
Pharmacy-specific batch, expiry and FEFO excluded.

## Changed files in this branch
- shared/stock-cycle-count.ts: new pure G07 plan; NO database write.
- tests/stock-cycle-count.test.ts: six tests.
- shared/product-variant-contract.ts: new pure G08 option identity and exact snapshot; NO database write.
- tests/product-variant-contract.test.ts: four tests.
- scripts/agent05-inventory-pg-qa.ts: localhost-only random disposable PostgreSQL18 DB, migration apply/replay, seven focused suites in separate child processes.
- This handoff document. No existing SQL or historical financial source modified.

## G07 next approved migration design (A00 MUST reserve number first)
Need transactionally incremented stock_revision for every actual stock_on_hand and reserved_pieces change, across all existing writers; PostgreSQL row trigger is the preferred review candidate so ABA sale then return does not look unchanged. Add tenant-scoped cycle count evidence and append-only lifecycle records with immutable unit/system/reserved/count snapshots, observed revision, actor, reason, status and approval. FORCE RLS, composite tenant FKs and restricted app privileges. OWNER may approve/reject only after role/subscription recheck inside the same tenant transaction; CASHIER approval is forbidden. Explicit cashier count submission permission is undecided, so deny until specified. Approval locks count then product in consistent order, revalidates revision, counted cannot fall below reservation; executes one stock adjustment movement/audit and idempotency result in one transaction, no negative stock. Divergent revision requires recount, not silent overwrite. Required PG concurrency: sale/count, receive/count, refund/count, ABA, double approval, two-shop RLS, cashier 403, no subscription, replay/rollback.

## G08 next phase design (A00 reviews first)
Preferred reuse path: model each sellable size/color variant as an actual catalog_products child (its own SKU, generated barcode, physical/reserved stock) and add one tenant-scoped base-parent-to-child variant link table. Existing checkout, invoice product_id, receiving, reservations, partial refunds, stock movement and StockLabels then operate on concrete child rows, without a parallel variant ledger or checkout. Unique (shop,parent,normalized size,normalized color) and one-to-one child link; composite tenant FK, forced RLS, owner edit audit. Parent totals may be read-only sums and never counted twice; parent existing inventory cannot be split without explicit audited migration. Need old-product compatibility and historical invoice immutable identity, two-tenant SKU/size-color races, QR scanning/return tests and Web/Android UI. These are proposals, NOT approved schemas or live features.

## A00 unique migration coordination
Latest origin/main SQL ends at 055. 056–058 Dealer and 059 Consent are independent in-flight candidates, per docs/OZZYL-INTEGRATION-OWNERSHIP-REVIEW-20261111.md. NO migration number reserved in this branch; do not guess 060, overwrite 001–055, or alter production. Coordinator must allocate numbers/approve count and variant schema in collision-safe forward order before any integration.

## Direct test evidence (task worktree 2026-11-11)
- npm ci --ignore-scripts --no-audit --no-fund: PASS.
- node --import tsx --test tests/stock-cycle-count.test.ts tests/product-variant-contract.test.ts tests/purchase-pack-conversion.test.ts tests/purchase-receiving-quantity.test.ts: 22/22 PASS, 0 skipped.
- Baseline measured/pack combined: 16 PASS, 1 SKIP (measured tracked DB test skipped in the non-disposable invocation; not counted PASS).
- npm run typecheck: PASS. npm run build: PASS, non-blocking bundled JS chunk warnings.
- POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts: PASS; disposable PG18 migration/privileges/RLS preflight, 8/8 stock guards, 18/18 ops, build.
- npx tsx scripts/agent05-inventory-pg-qa.ts: PASS, disposable PG18 migrator applied and replayed, 7 suites and 36/36 tests: supplier-purchase 1, catalog-import 1, supplier-paid-return 12, purchase-pack 4, purchase-receiving 8, G07 6 and G08 4. Tests include actual shop role and tenant/RLS API negative cases.
- Isolated Chromium browser batches 24, 20, 21, 1 PASS: weighted CSV, weighted stock, supplier paid return, subscription notice, supplier purchases, tracked orders, authenticated routing, barcode roundtrip = eight spec files PASS. Batch 4: catalog import PASS, unrelated Cash Shift FAIL.
- Full npx tsx scripts/verify-retail-qa.ts: NOT CERTIFIED. npm run test:serial exceeded 110-second child timeout, then a late test saw dropped disposable DB (PostgreSQL 3D000). No full serial PASS claim. Split batches/longer isolated timeout required.
- Cash Shift browser failure outside Agent05 scope: browser-tests/cash-shift.spec.ts did not show expected CASH প্রদান নিশ্চিত message. A00 / Finance lane review; no Cash Shift source changed.

## Release and A00 handoff
No new migrations, no runtime API, no merchant stock change and no live database mutation. Base branch is not merged; production and Android APK not deployed. This is a safe contractual foundation and evidence only; G07/G08 remain OPEN at full acceptance. A00 must (1) reserve unique future migrations after outstanding Dealer/Consent, (2) approve parent/variant and count authorization, (3) review unrelated Cash Shift failure, (4) run final combined SHA split full regression, PG18 concurrency and restored-copy RLS, Web/Android/browser/hardware gates, then separately authorize integration/release.
