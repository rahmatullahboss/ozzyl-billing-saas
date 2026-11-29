# A00 — Imported PURCHASE cost-class provenance, original authenticated fail-first closure

**Date:** 2026-11-29. **Repository:** `rahmatullahboss/ozzyl-billing-saas`. **Source base/Main:** `c9ba20b1ddb6510ba9d88382ea15a701e1ffbd45`. Scope: existing COGS and Finance **read-only verification**, no posting writer, original money, migrations, R2 or Production config modified.

## Exact defect reproduced

The original three signed PO/GRN/stock purchases and one authenticated Pharmacy sale on local PostgreSQL 18 had genuine original GRN acquisition of **500 minor**, distinct valid posted WAC **543 minor**. Within a disposable owner-only SQL transaction and savepoint, the historical immutability trigger was temporarily disabled **only for local QA**, and one PURCHASE `cogs_stock_events.unknown_reason` was changed from `NON_SALE_PURCHASE_ASSET` to `MISSING_RECEIPT_PROVENANCE`. Original PO/GRN, physical PURCHASE movement, original receipt money and all immutable customer records were otherwise unchanged.

Actual original authenticated fail-first:
- Product `hasSource()` remained `true`, contrary to corrupt PURCHASE classification; expected `false`.
- After correcting source predicates, historical product valuation remained `KNOWN` despite invalid cost classification: actual error `'KNOWN' !== 'UNKNOWN'`.
- Original supplier-return Finance classified the same invalid source `known=2` before read-only consistency correction, though original supplier credit was still recorded.

## Complete readback correction

The original valid PURCHASE COGS event is an inventory **asset receipt**, not an expensed SALE COGS. A SOURCE-VERIFIED PURCHASE must have **`cost_minor IS NULL`** and **`unknown_reason='NON_SALE_PURCHASE_ASSET'`**, in addition to already established exact original tenant, PO line/order/product, GRN pack factor and original receipt cost, PURCHASE movement before/after/delta, signed event valuation version. The source-owned proof enforces these conditions in:

- `src/retail/original-cogs-source-proof.ts` shared invoice margin, immediate refund and inventory source coverage.
- `src/retail/cogs-physical-evidence-audit.ts` physical PURCHASE certificate and subsequent SALE/RETURN source lookup.
- `src/retail/cogs-historical-valuation.ts` historical SALE/RETURN receipt-source lookup **and direct original PURCHASE movement** (including an explicit `purchaseReason` field; invalid source no longer yields historical KNOWN).
- `src/branch/g16-supplier-return-finance.ts`, `src/branch/g16-disposal-finance.ts`, `src/branch/g16-transit-loss-finance.ts`, `src/branch/g16-recorded-operating-result.ts` all original Finance verification queries.

`src/retail/pharmacy-sale-cost-proof.ts` already refuses to certify the per-lot rational acquisition unless the referenced SALE's physical source is certified. No need to rewrite it for classification. The original acquisition minor and mutable/current posted WAC remain separate, neither substituted for missing original provenance.

## Risk-based signed regression and deterministic rollback

- Original authenticated Pharmacy, exact 87+145 **review-only** 232 PG18, **8/8 PASS**: one incorrect imported PURCHASE classification among genuine other purchases invalidates inventory source, historical pool, original physical PURCHASE and SALE, RI06 invoice gross margin and Pharmacy lot acquisition/WAC verification. Rollback restores original financial/stock/COGS/audit row hashes and verified cost, including 500-vs-543 distinction. Markers:
  `A00_IMPORTED_PURCHASE_COGS_COST_CLASS_SOURCE_PARITY_PASS` and `A00_IMPORTED_PURCHASE_COST_CLASS_ORIGINAL_RI06_PARITY_PASS`. Existing fixture explicitly requires these markers; cannot claim PASS without exercising negatives.
  ```sh
  NODE_ENV=test A00_G16_232_PHARMACY_ORIGINAL_COST_QA=YES A00_GRN_ORIGINAL_PO_COGS_READ_QA=YES A00_GRN_MARGIN_CROSS_REPORT_QA=YES A00_GRN_COGS_EVENT_LINEAGE_QA=YES node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs
  ```
- Original signed Supplier/GRN/AP/Cash/Return exact 232 PG18 **5/5 PASS**: misclassified sidecar makes verified carrying cost `UNKNOWN`; customer Supplier credit remains recorded and no actual receipt/refund/bank amount changes; 19 original Finance/Stock/Audit row hashes unchanged after SAVEPOINT rollback. Mandatory marker `A00_ORIGINAL_SUPPLIER_IMPORTED_PURCHASE_COST_CLASS_UNKNOWN_PASS`.
  ```sh
  NODE_ENV=test A00_SUPPLIER_COGS_SIDECAR_QA=YES node scripts/a00-232-supplier-finance-original-qa.mjs
  ```
- New pure reconciliation regression for a source-valid original `PURCHASE` plus wrong `unknown_reason`, illicit recognized `cost_minor`, and inconsistent GRN acquisition. Historical source no-opening case has positive **500 minor**, corrupted classification has `UNKNOWN`. `tests/a00-purchase-source-classification.test.ts`. Existing historical valuation unit fixture now explicitly supplies `purchaseReason:null` for SALE/RETURN events.
- `npm run typecheck` PASS after fixture compatibility correction.
- Existing A00 real SQL catalog and historical import detector already rejects incorrect PURCHASE `cost_minor` and classification; source SQL/ACL unchanged in this correction.

All test mutations are scoped to disposable PG18, with local-only opt-in. No live synthetic stock/payments, no introduced migration, no unnumbered alternative admission. This is **A00 QA**, not independent A2 certification.

## Remaining mandatory gates

Seven excluded SQL alternatives overall independent A2 **HOLD**, final A6 whole-V1 **NO-GO/no current exact-SHA GO**, genuine signed trusted same-XID fully forged partition still not proven, authentic imported merchant history unqualified, encrypted R2 DB+private-media independent ciphertext restore/failback and real Android/scanner/POS58/POS80 signing and merchant stock witness unavailable. Do not deploy the 232 review-only schema/runtime until ALL mandatory release gates genuinely pass. Existing Production (older `candidate-31d8e757`, 72 migrations) must remain unchanged.
