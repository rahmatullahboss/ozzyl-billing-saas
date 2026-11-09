# Ozzyl POS — G01 Phase II Receiving Implementation and Local QA
Date: 2026-11-09 Asia/Dhaka
Base main: `bb937c58e23c14264a6c75b4a203e864cba18547`
Tested candidate implementation: `f10f0934653ea5a8c845e98083dce79ab7011093`
Branch: `task/pos-g01-receiving-phase2-20261109`

## State: TASK BRANCH ONLY / NO MAIN MERGE / NO PRODUCTION DEPLOY
Features:
- Forward SQL `031_purchase_goods_receiving.sql`, immutable per-shop receipts and receipt lines, composite same-shop receipt→PO→product identities, RLS, restricted runtime grants, purchase stock movement linked uniquely to accepted receipt line.
- `POST /api/shops/:shopId/purchases/:orderId/receipts`: owner-only, active membership/subscription revalidated inside scoped transaction; idempotency hash + replay; row-locked PO/products; exact bigint pack/grams/poisha; partial or full receipt; over-receipt denied; stock increment and PURCHASE audit movement in the same transaction; no changes to reserved stock or invoice records.
- `GET purchase detail` now includes ordered/received base units and immutable line identifiers.
- Owner UI lists received/remaining and permits several physical deliveries for one PO, with safe retry key on an ambiguous network response.
- Explicit `payableRecorded:false`: NO Supplier Payable, manual settlement, bank balance mutation or management Expense entry. Receiving without payable is still an accounting gap; not certified for live merchant use.

## Exact source QA
- `node --import tsx --test tests/purchase-receiving-quantity.test.ts`: 8 PASS / 0 FAIL / 0 SKIP.
- `npm run typecheck`: PASS.
- `npm run build`: PASS (earlier API slice `c0d9c73`; latest UI `f10f093` rechecked TypeScript PASS; final full build on latest UI still required).
- `node --import tsx scripts/verify-purchase-receiving-qa.mjs` on exact branch `0f81827`: TWO execution passes of SQL migration (first 27 applied; second 0 applied, 27 skipped); 13 PASS / 0 FAIL / 0 SKIP (4 pack conversion, 8 receiving quantity, 1 full DB supplier-receipt integration containing authorization, concurrency retry, stock and RLS assertions). Self-owned 127.0.0.1:55492 QA database dropped.
- `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=17 OZZYL_E2E_END_BATCH=17 npx tsx scripts/verify-pos-isolated-release.ts` exact `f10f093`: 2 browser spec files completed / PASS; disposable DB dropped. Full owner flow includes 2×25KG purchase, 1 sack received, remaining sack received, final stock 50 KG.
- Earlier `scripts/verify-weighted-stock-qa.mjs` on `c0d9c73`: SQL migration twice PASS in two disposable DBs, then monolithic `test:serial` exceeded its 110s subprocess timeout. NOT PASS; neither a test assertion failure nor completed full regression. Both owned QA DBs dropped.

## Mandatory release blockers
1. Implement G01 Phase III: supplier payable created ONLY from accepted delivery; manual partial payment/returns; no expense double posting, no fake BANK/mobile settlement.
2. Full serial and independent security/RLS/financial regression on exact combined candidate, migration against restored production DB copy, encrypted DB+media backup & independent restore, current live readiness.
3. Reconcile concurrent origin/main and unpublished local main; non-force merge only when all guards PASS.
4. Physical merchant acceptance and role-based use.

Related requirements: [73 master gap](73-UNIVERSAL-RETAIL-GAP-MASTER-20261109-BN.md), [75 Supplier & Receiving contract](75-SUPPLIER-PURCHASE-RECEIVING-CONTRACT-20261109-BN.md).
