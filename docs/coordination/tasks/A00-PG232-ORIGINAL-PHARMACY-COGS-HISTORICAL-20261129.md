# A00 — Original Pharmacy acquisition cost and COGS lineage admission hardening

**Date:** 2026-11-29. **Base GitHub Main:** `ce95952d516c45022875d0da1c0350c6c12a5446`.
**Task:** `task/a00-pg232-historical-pharmacy-cogs-20261129`.
**Changes:** extend existing read-only `a2-historical-grn-cost-admission-preflight.mjs` using original `cogs_stock_events`, `cogs_product_valuations`, `pharmacy_product_controls` and original purchase receipt lines, update fixed-result shape of the real Production-derived clone scanner. No app/SQL/manifest/historical receipt change and no Production writes.

## Original financial integrity requirements

In addition to the existing active and depleted lots with missing GRN, wrong original product, NULL/negative acquisition cost and duplicated source binding, this scanner now rejects three distinct source ambiguities:

1. An original Pharmacy-related **recognized** `SALE`, `DAMAGE` or `SUPPLIER_RETURN` `cogs_stock_events` entry with `cost_minor IS NULL`: `unknownPharmacyRecognizedCogs`.
2. Any Pharmacy valuation whose `cogs_product_valuations.unknown_base>0`: `unreconciledPharmacyOpeningBase`; never invent an opening-cost figure from mutable WAC.
3. A Pharmacy `PURCHASE` COGS sidecar entry whose `source_purchase_receipt_line_id` lacks an authentic matching-product supplier receipt: `pharmacyPurchaseCogsWithoutOriginalGrn`.

**Important distinction:** a correct original `PURCHASE` sidecar is a *non-sale asset* event. Its `cost_minor=NULL` / `unknown_reason=NON_SALE_PURCHASE_ASSET` is explicitly accepted when its genuine original receipt is joined; the scanner does not erroneously classify purchases as unrecognized COGS.

## Exact changed tests

The original `pg_temp` supplier GRN example of five pieces at original acquisition cost **500 minor** now also contains a legitimate original PURCHASE valuation/COGS event. Three new transactionally rolled-back corruptions are: unrecognized sale COGS, positive unknown opening balance and detached purchase sidecar receipt. This brings the **synthetic imported GRN+COGS anomalies detected to 8**, with all public production tables/triggers untouched and no substitution of original cost by WAC.

Command: `AGENT6_V1_DISPOSABLE_PG18=YES NODE_ENV=test node scripts/a2-independent-sql-232-pg18-qa.mjs`. **Exit 0** (~16.340s); 7 final effective functions, two deferred partial and two pack guards, 15 FORCE RLS, all 87→232 hashes/rollback/replay, six original pack and eight original Pharmacy cost anomalies, disposable cleanup PASS.

The **same exact source SQL** is emitted to the network-none disposable production-copy clone scan. Command: `A00_REAL_PRODCOPY_QA=YES NODE_ENV=test bash scripts/a00-production-copy-offline-232.sh`. **Exit 0** (~11.626s): 5 pack + **7 Pharmacy** read-only categories zero on actual Production-derived 72→232 clone, 103 original data table hash parity, rollback/replay, RLS/ACL, clone cleaned, live ledger still 72.

## A2 independently coordinated exact-SHA review

In separate clean A2 checkout, exact `99ee867cf52d7cc1ac327d3459ff0cf6e7be0937` passed the modified 232-schema isolated catalog/migration QA (~17.164s) and actual 72→232 production-derived RAM clone (~11.810s); both clones cleaned, no Production changes. An independent A2 source reviewer returned **scoped PASS** for the three new original Pharmacy COGS/valuation/PURCHASE provenance classes, valid original non-sale PURCHASE NULL-cost exception, rolled-back synthetic `pg_temp` fixtures and read-only live-derived clone aggregate check. Full seven-excluded-alternative A2 semantic admission remains **HOLD**. Reviewer caveat: PURCHASE sidecar check explicitly ensures original receipt/product match, while historical receipt-level source check separately verifies acquisition cost and base units. Neither replaces signed original business acceptance on independently restored corrupt source.

**Limitation:** live 72-schema does not yet contain the Pharmacy/pack tables; zero findings after their fresh creation is not a real-world historic import repair certificate. Actual original verified GRN-vs-WAC business positives are reused from earlier unchanged-source 8-case Pharmacy acceptance. The full seven omitted SQL equivalence, signed approved-writer forged full mixed-partition deferred case, independent R2 byte restore, owner Android physical UAT, complete A2/A6 release certification remain HOLD. This report and test additions are not Production migration admission.
