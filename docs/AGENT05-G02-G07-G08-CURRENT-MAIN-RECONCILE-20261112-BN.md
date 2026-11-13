# Agent 05 — G02/G07/G08 current-main reconciliation (2026-11-12)

Repository: rahmatullahboss/ozzyl-billing-saas
Agent branch: task/agent05-g02-g07-g08-20261111
Reconciled main SHA: 2006039299cfd225f6c5e741efade0c13bfbc4f6
Task-only merge: a6c7ab8f8d1ac7364154440b7c58471565947eb3
Authority: A00 owns migrations, integration and production release. Neither G07 nor G08 is merged or active in production.

## Reconciliation
- Main has 60 registered canonical migrations through 064; 065 is separate future candidate. G07 and G08 remain UNNUMBERED and unregistered. No historical numbered SQL or canonical manifest changed by Agent05.
- Main introduced AUTH064 fail-closed public signup. Agent05 browser tests no longer depend on Mailpit or public signup: existing guarded test-only disposable Owner session helper is reused. Guard requires a unique random localhost PG18 55492 QA database, non-production runtime and a loopback web origin. No production auth or signup logic was weakened.
- All Agent05 migration QA harnesses compare actual current canonical manifest length rather than stale 51.

## New G02 exact-quantity acceptance
- New test: tests/agent05-g02-pack-order-return-pg.test.ts, added to scripts/agent05-inventory-pg-qa.ts. This tests existing Supplier Purchase, Goods Receiving, Stock, Tracked Orders, Delivery, Return and Ledger. No duplicate engine or business-writer code changes.
- Exact order: 2 packs x 1.25 KG and 3 bottles x 0.75 L = 2500 grams plus 2250 millilitres, supplier total 86000 poisha.
- Partial receipt 1: 1250 grams, 1500 millilitres, supplier payable 49000 poisha. Receipt 2: 1250 grams, 750 millilitres, supplier payable 37000 poisha. Idempotency and over-receipt guard checked.
- Supplier return of 250 grams: credit exactly 5000 poisha; no bank payment/refund invented; exact physical stock decreases.
- Tracked order: 0.500 KG and 0.500 L are reserved independently; handover of 0.250 KG and 0.250 L decreases physical and reserved without conflation.
- Inspected restockable 0.250+0.250 measured return: physical is restored and financial credit 20000 poisha. A second unhanded 0.250+0.250 return releases reservation and credits remaining 20000 poisha. Final physical stock is 2250 g and 2250 ml, reserved=0; due=0, no fake payment record.
- Real PostgreSQL tests cover OWNER/CASHIER negative access, cross-shop RLS, immutable stock movement sums, and no phantom Expense/settlement.

## Fresh local acceptance after latest-main branch reconciliation
- G02/G01/G05 and pure G07/G08: 8 focused suites, **37/37 PASS** with PostgreSQL 18.6, apply 60 / replay skip 60 canonical migrations; all disposable databases dropped.
- G07+G08 full combined: **3/3 PostgreSQL native API suites PASS** with both unnumbered candidates on a random disposable database and canonical migration ledger untouched.
- G08 Chromium: **2/2 PASS** after AUTH064 guarded QA fixture, including ordinary POS stock decrement, groups/variants pagination, Bengali/English UI and responsive layout.
- G07 Chromium: **1/1 PASS** after AUTH064 guarded QA fixture, including pending approval, owner approval and count display.
- Default-OFF POS core: **8/8 stock guard, 18/18 operations PASS**, TypeScript PASS and Web/API build PASS.
- No current user, merchant or production database, R2 asset, payment or hardware modified.

## A00 HOLD gates
1. A00 must reserve separate new forward-only migrations AFTER reconciliation with canonical 064 and candidate 065. Do not guess names or overwrite 001–064.
2. Full exact merged-SHA regression of all agents including AUTH064, G11 coupon candidate, Cash Shift, delivery/return, finance and security; focused Agent05 PASS does not certify the full release.
3. Physical barcode printer, 38mm sticker, POS58/80, scanner and signed Capacitor Android device UAT still required.
4. Restored-production-copy PG/RLS and trigger lock/throughput review, rollback/recovery gates, plus G07 UI English translation QA remain open.
5. Both G07 and G08 runtime/compile flags default OFF; task branch is not production or main.
