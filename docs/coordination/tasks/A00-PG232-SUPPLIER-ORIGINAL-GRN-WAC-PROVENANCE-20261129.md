# A00 — Original supplier GRN/PO provenance correction in Finance, disposal, transit loss and operating result

**Date:** 2026-11-29. **Repository:** `rahmatullahboss/ozzyl-billing-saas`. **Base source:** verified GitHub Main `85a1834bd506e47d0ddd8469231dac15831f7e3c`. **Task branch:** `task/a00-supplier-return-grn-lineage-hardening-20261129`.

## Real defect found in original authenticated business workflow

An existing authentic Fastify/PG18 original supplier return was posted using a genuine Purchase Order, GRN, payable, manual bank and drawer cash settlement, refund receivable, stock movement, source-tagged COGS and original invoice/session/tenant authority. Its branch report correctly distinguished **supplier credit** from independently priced **WAC carrying cost** when source history was unmodified.

However, the original report's `VERIFIED_RECEIPT` source proof checked the `cogs_stock_events` → `purchase_receipt_lines` → `stock_movements` chain without requiring the original `purchase_order_lines` packing and recorded acquisition-cost contract. An imported or maintenance-corrupted historical PO can contradict its old GRN but remain consistent with its own table CHECK; the report would still mark carrying cost **verified**. This can overstate verified cost and distort supplier-return variance and operating-result reports. This defect is **not** a reason to change original refunds, AP credits, purchasing financial transactions, or the canonical COGS posting algorithm.

**Fail-first receipt (source before correction):**

```sh
NODE_ENV=test node scripts/a00-232-supplier-finance-original-qa.mjs
```

Original source-created PostgreSQL 18 disposable test: authentic supplier payables/cash/refunds and WAC positive cases PASS, then corruption scenario fails `'2' !== '0'` because branch supplier return finance had `known=2` despite the original PO pack factor no longer yielding its recorded GRN received base units. No Production data changed.

## Narrow application correction

The immutable original GRN, PO and WAC source-chain verification for `VERIFIED_RECEIPT` now joins the original PO source with:

- same `shop_id`, `purchase_order_line_id`, `order_id` and `product_id`;
- `purchase_receipt_lines.received_pack_quantity * purchase_order_lines.base_units_per_pack = purchase_receipt_lines.received_base_units`;
- `purchase_receipt_lines.received_cost_minor = ROUND(received_pack_quantity * unit_cost_minor)`.

The existing source `cogs_stock_events` and `stock_movements` identity/stock-before/after/version checks remain. The identical minimal lineage condition is applied to the existing read-only projections:

- `src/branch/g16-supplier-return-finance.ts`
- `src/branch/g16-disposal-finance.ts`
- `src/branch/g16-transit-loss-finance.ts`
- `src/branch/g16-recorded-operating-result.ts`

If historical source provenance is contradictory, **verified cost becomes unknown**, not invented from today's WAC, and unchanged original cash/credit/AP/stock transactions remain untouched. No new SQL migration, role privilege, GRN correction, historical backfill or activation setting.

## Original authenticated PostgreSQL 18 tests executed

The wrapper `scripts/a00-232-supplier-finance-original-qa.mjs` stages the original pinned 87+145 review-only SQL in an isolated disposable PostgreSQL 18, runs the source-owned `agent-c-g16-supplier-cash-http-qa.ts`, changes only the original fixture's expected ledger from 87 to 232, and requires original authenticated **5/5** supplier payout/refund/shift/branch-report evidence. It does not modify the application, manually install excluded SQL alternatives or connect to external data.

**Changed-path PASS**:

```sh
NODE_ENV=test node scripts/a00-232-supplier-finance-original-qa.mjs
```

- `AGENT_C_SUPPLIER_SETTLEMENT_HTTP 5/5 PASS`.
- `A00_SUPPLIER_RETURN_CORRUPT_ORIGINAL_PO_FINANCE_UNKNOWN_PASS`.
- `A00_232_ORIGINAL_SUPPLIER_GRN_PO_PROVENANCE_AUTHENTICATED_PASS`.
- `AGENT6_G16_232_DISPOSABLE_CLEANUP PASS`.

Within a real original transaction, two separate imported/privileged-history defect cases are tested using disposable owner role and savepoints: (1) altered PO `base_units_per_pack` with corresponding CHECK-valid `ordered_base_units`; (2) altered PO `unit_cost_minor` and matching CHECK-valid `line_total_minor`. In each case authentic original supplier credits persist as source-backed financial evidence, but supplier report marks both affected carrying costs **UNKNOWN** with `exactCarryingCostMinor=null`. Both savepoints are rolled back and original `known=2` source proves restorable. For both attacks, 19 scoped Finance/AP/cash/refund/stock/location/COGS/idempotency/audit table **row counts and deterministic MD5 row-content fingerprints** match the pre-attack baseline; original PO factor remains 2 after the whole QA transaction ends. This is a confirmed correction, not a synthetic read-only detector.

**Affected-source QA PASS:**

- `NODE_ENV=test A00_G16_232_PHARMACY_ORIGINAL_COST_QA=YES node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs`: original authenticated Pharmacy **8/8**, original GRN manufacturer and tenant evidence, original acquisition **500 minor** vs independently recorded WAC **543 minor**, exact FEFO/replay, isolated disposable cleanup.
- `node --import tsx --test --test-concurrency=1 tests/g16-finance-report.test.ts tests/g16-finance-period.test.ts tests/g16-supplier-return-evidence.test.ts`: original focused **17/17 PASS**.
- `npm run typecheck`: PASS. `git diff --check`: PASS.

**Correct evidentiary limits:** This is not proof of all seven omitted SQL alternative semantics nor actual customer imported corrupted GRNs. A larger optional original Pharmacy scenario combination was attempted but **not qualified**: mutually optional fixture setup caused duplicate branch membership or unexpected source-lot selection. It was not presented as a pass or a reproduced application defect; preexisting original Pharmacy **8/8 PASS** remains the reused source-identical positive subset. Full original supplier/Pharmacy user path requires independent A2/A6 final exact-SHA certification.

## Admission/deployment unchanged by engineering completion

Existing 87 registered source SQL, pinned 145 proposed SQL and existing 72 Production ledger hashes are not rewritten. SQL 72→232 remains proposed, `productionSqlAuthorized=false`; A2 overall seven-SQL semantic admission **HOLD**, A6 12-area **NO-GO**. Current POS host is `CI=1`, so genuine CP88 paired ciphertext R2 byte retrieval/decrypt/isolated restore cannot be claimed or bypassed; owner-controlled non-CI desktops offline. No attached Android 10, scanner, USB/Bluetooth POS58/POS80 printers, signing witness or merchant physical stock certification. Generic standing deployment approval remains, but does not replace mandatory release evidence. No Production in-place update, live SQL, cash/stock synthetic writes, R2 mutation, new installation or provider activation.
