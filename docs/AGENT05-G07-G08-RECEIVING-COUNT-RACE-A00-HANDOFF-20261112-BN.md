# Agent 05 — G01/G02 × G07 × G08 receiving/count lock-order evidence
Date: 2026-11-12 (Asia/Dhaka)

Repository: rahmatullahboss/ozzyl-billing-saas
Agent branch: task/agent05-g02-g07-g08-20261111
Canonical base: origin/main@762f86e3d9203af3adda5ce495eb26847611a79e
Integration / schema authority: A00 only. This handoff covers source and disposable PostgreSQL QA, not production.

## New adversarial cross-module regression
Tests: tests/agent05-g07-g08-receiving-race-pg.test.ts, added as fourth independently isolated native integration test to scripts/agent05-combined-inventory-pg-qa.ts.

This tests actual source-to-HTTP PostgreSQL behavior. No new purchasing, billing, cycle counting, variant, supplier return or finance engine was created.

1. Create an authorized OWNER and a foreign tenant in an isolated local PostgreSQL18 database, with a real G08 variant parent and its sellable child (SKU, initial stock=10), then a supplier and approved purchase order for three 12-piece cartons (৳120 each, purchase total ৳360). The parent must remain inactive and stock=0.
2. Submit a physical count for 9/10, then **concurrently replay** receipt of one 12-piece carton with the same idempotency key: exactly one receipt (201 + 200 replay), physical stock 22, stock_revision 1, payable ৳120. The count captured at revision 0 must fail OWNER approval with 409.
3. Submit count 21/22 then race **count approval against a second actual supplier receipt**. Only two linearizable outcomes are accepted: approval commits first (physical 33, revision 3; approved CORRECTION -1) or receiving commits first (physical 34, revision 2; count remains PENDING, approval 409). No double CORRECTION or lost PURCHASE stock may occur.
4. Complete the third receipt. Exactly three immutable PURCHASE +12 movements and exactly three supplier payables exist; an extra fourth receive request must fail.
5. Sell two units using existing POS checkout and void the bill; verify matching SALE -2 and VOID +2, increasing stock revision on both transitions.
6. Open another G07 count and return five supplier items from the third receipt. **Two concurrent supplier-return requests with one idempotency key** must resolve once (201/200 replay), create exactly one SUPPLIER_RETURN -5, credit exactly ৳50, leave final supplier payable ৳70 on that receipt and ৳310 outstanding across all three receipts. No fake supplier payment or bank refund is created. The previous pending stock count approval fails with 409 because the stock revision advanced.
7. Foreign tenant cannot use another shop's G07 snapshot or purchase order; foreign supplier cannot be attached to the home-shop purchase. No parent-stock or sibling-product accidental mutation.
8. Assertions cover physical stock, revision CAS/ABA, immutable stock movement kinds and summed deltas, receipt/return idempotency, exact integer poisha liabilities, API OWNER/other-shop denial and canonical migration-ledger integrity.

## Latest acceptance results
- Actual PG 18.6 / 60 canonical schema manifest entries: applied once, replay all 60 skipped; both G07 and G08 **unnumbered candidates** applied only on unique ozzyl_r08_qa_* local disposable DB; schema_migrations remains exactly 60.
- New combined suite: **4/4 native PG tests PASS** (G07 owner/RLS/count, G08 variants/checkout/refunds, G07+G08 sale/void revision, G01+G07+G08 supplier receiving/count/return concurrency). Three additional full 4-suite runs PASS (**12/12 additional test cases**).
- Exact supplier-return replay, exact outstanding credit and wrong-payload-key 409 checks subsequently added; new full combined suite **4/4 PASS**.
- Prior current-main-reconciled baseline: Agent05 G01/G02/G05 37/37 focused PASS, G07 browser 1/1 bilingual/mobile PASS, G08 browser 2/2 PASS, POS core 8/8 stock, 18/18 ops, TypeScript and build PASS. These remain scoped—not full-system production release evidence.

## A00 integration / remaining HOLD
- G07 and G08 main retains only reusable pure contract foundations. API/UI and tables in this Agent05 branch are **not** main or production.
- Candidate SQL remains unnumbered: docs/agent05-candidates/g07_cycle_count_unnumbered.sql and docs/agent05-candidates/g08_product_variants_unnumbered.sql. Existing canonical 064 and independent G11 coupon 065 candidate must be reconciled with actual DB ledger and A00's other migration requests before assigning new forward-only immutable numbers.
- A00 should selectively review the G07 and G08 owned routes/components, not merge an entire diverged task branch's shared src/app.ts, StoreTools.tsx or numbered SQL into concurrent main. G07/G08 feature flags must remain OFF pending schema review.
- Need independent restored-production-copy DDL/index and FORCE RLS assessment, high-volume lock/timeout tests, all-agent current-SHA financial/auth/consent G11 integration, signed Android and physical printer/scan/hardware UAT before any production enablement.
- The test permits both legitimate race orders rather than relying on scheduler timing. It does not prove a strict p99 upper bound or that every production race under heavy load is safe.
