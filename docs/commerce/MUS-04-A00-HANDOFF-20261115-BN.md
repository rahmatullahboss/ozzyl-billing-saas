# MUS-04 — Scale, Pharmacy, Supplier Packs and Unit Alerts: A00 Handoff

**Issue:** https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/39  
**Isolated branch:** `task/mus-04-scale-pharmacy-purchase-alerts-20261115`  
**Base:** verified `origin/main` at `a32fa4781cf326df990640a14c8e385f0897c852`  
**Contract:** `docs/commerce/MULTI-UNIT-SELLING-MASTER-20261115-BN.md` on foundation branch `task/complete-multi-unit-selling-20261115`.

## Implemented, not activated

- `shared/scale-plu-barcode.ts`: strict 13-digit EAN, check digit, configurable prefix/PLU/value dimensions, exact BigInt measured base, explicit configured maxima, advisory embedded price and server-price match assertion. Config and PLU binding must be loaded from authenticated tenant-owned records. Not a payment, scanner hardware, or invoice writer.
- `src/pharmacy/unit-aware-fefo.ts`: tablet/strip/box/carton quantity -> exact pieces, per-product aggregated FEFO, split back into original line/batch allocations, authoritative dispensing gates, and original-factor return plan with inspection/quarantine. Reuses `batch-safety.ts`, `fefo-allocation.ts` and `dispensing-policy.ts`; does not issue an invoice or bypass pharmacy enablement.
- `src/retail/supplier-pack-factors.ts`: validates supplier/shop/product-bound versioned pack settings; freezes PO factor and plans partial GRN using the immutable original, not current profile. Existing `purchase_order_lines.base_units_per_pack` remains authoritative until A00 migrates profile references.
- `src/retail/unit-stock-alerts.ts`: exact per-selling-unit threshold -> canonical base, subtract locked/current outstanding reservations, no duplicate physical balances or floating-point stock.
- `tests/mus04-advanced-unit-planners.test.ts`: deterministic positive and adversarial tests for the above, including historical PO changes, pharmacy batch returns and policy denials.

## A00-owned integration needed before any claim of end-to-end completion

1. **MUS-01/02 contract first**: merge/reconcile product selling units, unit barcodes, locked quote, canonical checkout and original invoice-line snapshots. This branch is independently based on current main and does NOT duplicate `shared/selling-units.ts`, priced invoice writers or migrations.
2. **Scale source of authority**: create protected shop-scoped (ENABLE/FORCE RLS) versioned scale-prefix/PLU format/binding configuration through a centrally reserved numbered migration. Bind a barcode to an authorized active selling unit; resolve the shop, product and scale format server-side; use `parseScaleBarcode`, `assertScaleProductBinding`, and canonical `quoteSellingUnit` *inside existing authenticated checkout*. Fail for any money-only code without separately trusted weighed quantity. Embedded money must never set invoice price. Include refunds, scans, receipt reprint, and concurrency/tenant API tests.
3. **Pharmacy atomicity**: under canonical product and pharmacy batch locks, load actual available minus reserved saleable pieces, locked selling-unit factor and verified, shop-scoped dispensing evidence. Call `planPharmacyUnitCheckout` to plan, then persist unit factor and batch movement IDs on immutable invoice/stock rows in the same transaction; do not create a second pharmacy stock ledger. For returns call `planPharmacyUnitReturn` with original factor, original sale batch rows and audited inspection; quarantine unknown/expired/recalled. Require simultaneous return/refund/stock/idempotency negative and concurrency tests.
4. **Supplier templates**: A00 owns the new shop/supplier/product/versioned template schema, historical PO/GRN reference columns, FORCED RLS, append-only policy, grant audit and migration number. Existing PO+GRN already preserve `base_units_per_pack` and use `planPurchaseReceiptQuantity`; retain those original numbers. Purchase API may call `snapshotSupplierPackAtPo` only from locked owner-authorized supplier profile, and `planReceiptFromHistoricalSupplierPack` only from persisted original PO. Validate supplier refunds and cumulative costs using existing writer.
5. **Unit alerts**: A00 owns unit-threshold table/schema and catalog/alert route glue. Load reservations from existing canonical tracked-order writer as trusted shop+product base counts, then use `evaluateUnitStockThreshold`. Do not sum alternate-unit availabilities or use only `stock_on_hand`. Check migrations, RLS, OWNER-only threshold mutations and affected stock-alert API/PG tests.
6. **Integration file ownership**: only A00 edits numbered SQL, `src/migration-manifest.ts`, shared invoice writer, `src/app.ts`, contested stock/order writers and protected core. No conflicting edits from MUS-04. Have MUS-01/02 agree exact API and lock order before glue is merged.

## Test evidence and SKIP/HOLD

- New tests: 12/12 PASS using local Node/tsx.
- Combined MUS-04/purchase exact arithmetic: 24/24 PASS.
- Existing pharmacy FEFO/batch/dispensing/original-return cases: 45/45 PASS under `node --import tsx --test`.
- `npm run typecheck`: PASS after isolated `npm ci --ignore-scripts`.
- First standalone Node `--experimental-transform-types` invocation was **not a valid regression**: `batch-safety.ts` imports a `.js` specifier resolved to `.ts` only under tsx; rerun with tsx PASS.
- **HOLD**: active database routes, RLS migration, native scale hardware, production label-scanner calibration, legal DGDA/regulated dispensing, live receipts/payments and independent end-to-end PG/tenant/concurrent checkout tests. Not available in this branch because prerequisite schema/API owner contracts are pending. No merge, deployment or feature activation performed.
