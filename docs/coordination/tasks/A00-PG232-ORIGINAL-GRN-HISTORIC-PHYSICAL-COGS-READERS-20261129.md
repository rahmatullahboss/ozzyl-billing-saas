# A00 — Close original PO→GRN historical valuation, physical cost and signed SALE source parity

**Date:** 2026-11-29. **Repository:** `rahmatullahboss/ozzyl-billing-saas`. **Base:** remote Main `d8e35c2c0fc74a091654f72fafee82fb2b75d87d`. **Task branch:** `task/a00-original-grn-cogs-reader-parity-20261129`. The prior `7b16b389` Finance projection and `d8e35c2c` historical imported-source detector are preserved. No historical SQL edits; original 87 registered SQL, pinned 145 proposed, installed Production 72, and all existing receipts remain identical.

## Reproduced original business defect — real PostgreSQL 18, not a synthetic SELECT detector

The source-owned `scripts/a00-g16-pharmacy-location-http-qa.ts` created **three real authenticated Fastify supplier purchase, GRN, original physical and Pharmacy batch receipts** on isolated numbered 232 PG18, including original manufacturer, shop/owner authority and COGS sidecars.

The original `loadHistoricalProductValuation` correctly reported `KNOWN` for this positive purchase history. The fixture then used a disposable owner transaction/savepoint to change the **original PO unit acquisition cost** while updating the PO's own stored total to keep the original PO CHECK valid, leaving GRN, stock movement, COGS sidecar, Sale and invoice unchanged.

Before the correction, source-owned original authenticated test **FAILED**:
```
NODE_ENV=test A00_G16_232_PHARMACY_ORIGINAL_COST_QA=YES \
 A00_GRN_ORIGINAL_PO_COGS_READ_QA=YES node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs
# AssertionError: Original PO acquisition cost must not be replaced by mutable
# WAC in historical valuation; actual 'KNOWN' !== expected 'UNKNOWN'.
```

The existing historical valuation query matched original `purchase_order_lines` by GRN row/product/factor but did **not** match original `order_id` or immutable acquisition cost. The separate `src/retail/cogs-physical-evidence-audit.ts` PURCHASE and `VERIFIED_RECEIPT` source lookups similarly lacked this complete cost check. This was an actual read-only business assertion gap despite already-fixed supplier-return, disposal, transit and operating-result reports.

## Surgical actual application correction

- `src/retail/cogs-historical-valuation.ts`: both direct original PURCHASE receipt and sale/return `VERIFIED_RECEIPT` lookups now match original `shop_id`, PO line, parent `order_id`, product, `received_pack_quantity * base_units_per_pack = received_base_units`, `received_cost_minor = ROUND(received_pack_quantity * unit_cost_minor)`, and immutable physical PURCHASE movement identity.
- `src/retail/cogs-physical-evidence-audit.ts`: original PURCHASE, supplier original receipt and `SOURCE_LOOKUP_SQL` underlying SALE/RETURN sources apply the same original PO/GRN identity/quantity/acquisition-cost rules. Unmatched source becomes `UNKNOWN_ORIGINAL_RECEIPT` or `UNKNOWN_SOURCE_LINK` rather than invented exact WAC/original acquisition provenance.

No new SQL alternative installed, no privileged grants altered, no canonical cost writer changed, no guessed historical cost, no refund/payment/GL/stock mutation, no flags activated. This is read-only source-proof correctness consistent with original Pharmacy acquisition-cost vs pooled WAC distinction.

## Actual original business receipt and rollback parity

```sh
NODE_ENV=test A00_G16_232_PHARMACY_ORIGINAL_COST_QA=YES \
 A00_GRN_ORIGINAL_PO_COGS_READ_QA=YES node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs
```

Exit **0**, original authenticated Pharmacy **8/8**, including original local FEFO sale, immutable manufacturer snapshot, original acquisition **500 minor** vs actual recorded WAC **543 minor**, replay, tenant/role denial and full disposable PG18 cleanup. The wrapper now explicitly requires child markers for all newly added source proof tests; it is not possible to pass by skipping the opt-in tests.

Original source-owned new tests, each within a real transaction and followed by rollback:
1. Valid original three GRNs yield `KNOWN` as-of historical asset and three `ORIGINAL_RECEIPT_VERIFIED` physical-source rows.
2. Original source PO price mutation, original CHECK still valid, yields historical `UNKNOWN` and physical PURCHASE `UNKNOWN_ORIGINAL_RECEIPT`; 17 Finance/Stock/COGS/Audit table row-content/row-count fingerprints are restored exactly by rollback.
3. Original pack factor + PO ordered-base mutation, again CHECK-valid, yields historical `UNKNOWN` and physical PURCHASE `UNKNOWN_ORIGINAL_RECEIPT`; same 17-row-ledger parity after rollback.
4. Actual original authenticated Fastify SALE `POOLED_WAC_SOURCE_VERIFIED` has COGS 543 minor; after mutating the original source PO acquisition cost within a separate savepoint, the SALE becomes `UNKNOWN_SOURCE_LINK`, with no verified cost; rollback restores exact verified SALE evidence and 10-table money/stock/COGS/idempotency/audit hashes.

Other changed-path exact tests:
```sh
npm run typecheck
node --import tsx --test --test-concurrency=1 \
 tests/cogs-historical-valuation.test.ts tests/ri-exact-source-proof.test.ts \
 tests/g16-finance-report.test.ts tests/g16-finance-period.test.ts
```
TypeScript **PASS**, tests **27/27 PASS**, diff whitespace **PASS**.

**Evidentiary boundaries:** Imported/corrupted original customer Pharmacy receipt history is NOT present in the Production 72-installed database (new source tables are in proposed migrations). Synthetic owner changes within the disposable DB prove the specified code path, **not** recovered historical customer data. Not a full independent seven-SQL semantic admission, merchant physical Pharmacy witness, production readiness, or actual encrypted R2 restore.

## Release safety

Must preserve real A2 independent exact final seven-SQL overall PASS, final A6 12-area exact SHA GO, CP88 non-CI actual encrypted paired R2 ciphertext GET/decrypt/media and restored Fastify acceptance, physical Android 10/scanner/printer/signing and merchant witnessed stock acceptance. Current environment CI=1, ADB no hardware; do not bypass. Production SQL approval still false; live image/72 receipt/Finance/Stock unchanged. This source/QA commit is eligible for guarded Main fast-forward, **not** Production deployment.
