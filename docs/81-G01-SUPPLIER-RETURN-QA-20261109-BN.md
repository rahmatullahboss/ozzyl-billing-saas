# Ozzyl POS G01 — Supplier Return + Outstanding Payable Credit
Date: 2026-11-09 (Asia/Dhaka)
Task branch: `task/pos-g01-supplier-return-20261109`
Tested candidate: `d17fff3f84f4ab3d7e94a92499ecad1f4aa2fe93`
Starting main: `bb937c58e23c14264a6c75b4a203e864cba18547`
Dependency stack: G01 Receiving/AP (`031`/`032`) → G04 Walk-in (`033`) → G01 Supplier Return (`034`).

## Implemented in candidate, not production
- New immutable `purchase_supplier_returns` table. A return links exactly one receipt line, its owning payable, and the real product with shop-composite FKs and forced RLS.
- Owner-only `POST /api/shops/:shopId/purchase-payables/:payableId/returns` requires an idempotency key, reason, canonical base-unit quantity and verified receipt line.
- The transaction locks shop membership/subscription, original purchase order and stock product; validates not over-returned, stock minus reservations, matching unit, and remaining **unpaid** supplier payable.
- Cumulative fractional-price rounding allocates at most the original accepted line cost, without creating extra poisha from multiple partial returns. Accepted receipt evidence and supplier payments are immutable.
- One atomic `SUPPLIER_RETURN` negative stock movement and linked audit event per return. Original receipt, purchase order and invoice are not rewritten. The payable due is derived as **original - recorded payments - accepted return credits**, and manual payment posting uses that same due.
- Owner UI shows returnable amount, already-returned quantity, supplier credit, due, reason/reference entry, and safe same-key retry after an ambiguous request.

## Explicit limitation: paid supplier refund is NOT implemented
For a fully or partly settled payable, a return whose credit exceeds the remaining due is **rejected** with `SUPPLIER_REFUND_REQUIRED`. No bank balance, mobile wallet, expense, recognized refund, receivable or management ledger is silently adjusted. Vendor credit notes without physical goods return require separate evidence policy. A zero-cost return may have zero credit.

## Exact local QA results
- `npm run build` on `d17fff3`: PASS (TypeScript, Vite, API build). Vite emitted a pre-existing bundle-size advisory, not build failure.
- `node --import tsx scripts/verify-purchase-receiving-qa.mjs`: **19/19 PASS; 0 FAIL, 0 SKIP**, including 6 new pure return-credit tests and full synthetic two-tenant AP + return scenario; stock-reservation refusal, wrong receipt identity refusal, return-idempotency replay, paid-return prohibition, no Expense change, forced RLS.
- Forward migration `034`: isolated PostgreSQL fresh migration **30 applied**, replay **0 applied/30 skipped**, local disposable database dropped after test.
- `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=17 OZZYL_E2E_END_BATCH=17 npx tsx scripts/verify-pos-isolated-release.ts`: **2/2 browser specs PASS**, including Owner Purchase Draft → Confirm → Receive 50 KG → Return 5 KG → Stock 45 KG → Record partial payable payment. Local DB dropped.

## Remaining release gates
- Full regression suite previously exceeded the runner's 110-second cap and is **not certified**. Independent security/accounting review, latest-origin/main conflict check, restored-production schema/data rehearsal, encrypted R2 DB+media backup + independent restore, and live server authorization are mandatory before merge/deploy.
- Supplier paid refunds, original cost allocation/COGS, and physical merchant UAT remain OPEN. Do not claim full G01 completion or certified accounting.
- Do not modify production/migrate live data based solely on this document.
