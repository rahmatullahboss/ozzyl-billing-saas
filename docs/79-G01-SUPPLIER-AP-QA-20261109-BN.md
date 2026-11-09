# Ozzyl POS — Supplier Goods Receiving + Payable / Manual Settlement QA
**Date:** 2026-11-09 Asia/Dhaka  
**Canonical main before task:** `bb937c58e23c14264a6c75b4a203e864cba18547`  
**Tested feature SHA:** `e293c5e256e080a4c0ae05b50c619b079f75b8e1`  
**Branch:** `task/pos-g01-receiving-phase2-20261109`

## Candidate implementation (NOT deployed)
1. Forward immutable migrations **031** for purchase receipts/stock events and **032** for supplier payable and manual payment evidence, tenant-composite foreign keys, FORCE RLS, restricted runtime grants.
2. Purchase Order `ORDERED` → partial `PART_RECEIVED` → `RECEIVED`; only physically accepted pack quantities add exact canonical stock. Each receipt creates a supplier payable in the **same** transaction; no supplier AP from unreceived orders.
3. Supplier payment partial or full, recorded as CASH, MANUAL_MOBILE or MANUAL_BANK evidence. Idempotent retries, owner-only, no excess payment, audit and immutable rows.
4. A manually recorded bank/mobile settlement **does not deduct any real bank account or prove transfer execution**. Supplier payables are NOT Management Expenses or retail sales. No new profit/COGS claim.
5. Owner UI shows ordered, accepted, remaining stock, due, payment method and manual reference. Payment and Receiving POSTs retain request keys on ambiguous network failure.

## QA run results
- `node --import tsx scripts/verify-purchase-receiving-qa.mjs` at `1321037`: 28 forward migration entries applied once and replay skipped 28; **13/13 PASS**, 0 FAIL, 0 SKIP, including two-tenant RLS, cashier denial, overreceipt, receipt and payment idempotency, partial/final stock and payable balances, no expense double-post. Disposable localhost PG was dropped.
- Latest owner UI `e293c5e`: `npm run build` PASS (includes TypeScript); browser batch **17/17 selected** means `OZZYL_E2E_START_BATCH=17` and `END_BATCH=17` — **2/2 browser spec files PASS**. The Supplier browser spec covers creating a 2×25kg purchase, receiving 1+1 sack, stock reaching 50 KG, and recording partial supplier payment. Its disposable database was dropped.
- Earlier monolithic all-tests runner timed out at its 110-second subprocess cap; this is **NOT** a passing full regression. Targeted native suite succeeds.
- No production database changed, and no production migration/deployment/merge performed by this task.

## Not yet delivered / release blockers
- **Supplier purchase returns / damage / credit notes / vendor refund** with signed compensating stock and payable/credit evidence (part of G01).
- Full independent security + financial regression, restored-production upgrade rehearsal, R2 encrypted DB+media restore, latest main integration and exact combined SHA re-test.
- Physical merchant device/UAT and cash/Bank Book manual reconciliation. G03 Cash Shift and G04 Walk-in remain separate gaps.

This candidate may be reviewed/tested but **MUST NOT be released automatically**. G01 is still PARTIAL.
