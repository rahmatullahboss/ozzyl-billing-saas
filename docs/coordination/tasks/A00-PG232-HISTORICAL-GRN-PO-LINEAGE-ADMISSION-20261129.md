# A00 — Imported Pharmacy GRN→original PO lineage admission gate and Production-derived 72→232 clone

**Date:** 2026-11-29. **Repo:** `rahmatullahboss/ozzyl-billing-saas`. **Base GitHub Main:** `7b16b389f5d7ae89538e578c5334dbeba686454b`. **Branch:** `task/a00-historical-grn-po-admission-preflight-20261129`. This extends the actual application reporting-integrity fix `7b16b389` (supplier/disposal/transit/operating-result original PO quantity+cost checks), **not** a substitute for that fix or an independent A2 certification.

## New exact original imported-history invariant

The existing read-only Pharmacy original-GRN admission preflight had eight categories covering missing original GRN, missing/duplicate batch source, unknown recognized cost, missing original purchase sidecar, etc. However, an imported original batch with a present `purchase_receipt_line_id` could still refer to a GRN contradicting the **purchase-order source**: wrong `base_units_per_pack` or `unit_cost_minor` while the PO's own CHECK remains valid. This would escape original admission even though the corrected runtime Finance report must mark its original GRN WAC-derived cost `UNKNOWN`.

The ninth source category `invalidOriginalPoLineage` now checks Pharmacy batch→same-tenant original GRN→same-tenant original purchase-order line (`purchase_order_line_id`, `order_id`, `product_id`), requiring both:
- `received_pack_quantity * base_units_per_pack = received_base_units`;
- `received_cost_minor = ROUND(received_pack_quantity * unit_cost_minor)`.

A missing PO, wrong product, contradictory pack factor or contradictory original price is an admission anomaly. The canonical Production-derived clone verifier `scripts/a00-production-copy-historical-sql.mjs` expects this ninth field. The **original synthetic PG18** test fixture uses a real five-piece original mock PO and GRN at 500 minor, then tests two independently rolled-back imported faults: altered PO pack factor and altered PO unit price. No guessing from current WAC, no customer backfill, no original SQL rewrite, no Production mutation.

## Test-first and exact executable results

**Before scanner correction:** `NODE_ENV=test AGENT6_V1_DISPOSABLE_PG18=YES node scripts/a2-independent-sql-232-pg18-qa.mjs` exited **1**, specifically `Missed imported original GRN ambiguity: invalidOriginalPoLineage` (other original PG18 schema/catalog tests had passed). This is a true failing test before scanner correction.

**After scanner correction**, the same full A2 executable SQL/catalog/negative suite exited **0**:
- `A2_232_SEVEN_EFFECTIVE_SQL_CATALOG_PASS`: all seven original omitted source effective owner/SECURITY DEFINER/EXECUTE identities, exact two deferred constraints and two pack guard attachments, reported `sourceDisposition=REVIEW_ONLY_NOT_ADMITTED`.
- `A2_232_HISTORICAL_IMPORT_DETECTOR_PASS`: pack six categories and 10 synthetic corruption cases.
- `A2_232_HISTORICAL_GRN_COST_DETECTOR_PASS`: nine read-only categories including `invalidOriginalPoLineage=0` on empty original 232 fixture, and **12** synthetic imported cost anomalies independently detected with full transaction rollback.
- `A2_232_CANONICAL_PG18_PASS`: 87 registered → 231 → intentionally fail 246 (ledger remains 231) → 232 → 232 replay unchanged, original 87 hashes preserved, checksum tampering denied.
- `AGENT6_V1_DISPOSABLE_CLEANUP PASS`.

**Original Production-derived data clone** (new scanner readback—not merely a synthetic empty table assertion):
```sh
NODE_ENV=test A00_REAL_PRODCOPY_QA=YES bash scripts/a00-production-copy-offline-232.sh
```
**Exit 0**, locally network-isolated disposable PostgreSQL 18 clone, temporary RAM-only original production data (never on host disk), no Production DDL or customer row values printed:
- `A1_REAL_COPY_160_ATOMIC_SCHEMA_LEDGER_AND_ROWS_ROLLBACK_PASS` — failed 160 pending migrations restore original 72 schema/ledger and source-row fingerprints.
- `A1_REAL_COPY_EXACT_232_LEDGER_HASHES_PASS`; `A1_REAL_COPY_REPLAY_ZERO_PENDING_PASS`.
- `A1_REAL_COPY_ORIGINAL_PACK_GRN_IMPORT_INTEGRITY_PASS {packChecks:6,pharmacyChecks:9,originalDataDerived:true,productionSqlChanged:false,releaseApproved:false}`.
- `A00_REAL_PRODUCTION_COPY_72_TO_232_DATA_COMPAT_PASS originalDataTablesVerified=103 originalDataPreserved=true effectiveACL_RLS=true liveLedger=72 cloneLedger=232 productionSql=false`.
- `A00_PRODCOPY_CLONE_CLEANED` — ephemeral clone terminated.

**Scope limit:** The observed original production snapshot had **no anomaly count** in the new original-PO category after isolated upgrade; this does **not** establish genuine historic corrupt customer Pharmacy batch coverage when the live 72-ledger schema predates many newly created tables. The 12 adversarial imported cost cases are synthetic controlled import validation. The actual positive/negative original authenticated supplier return and 19-table Finance/Stock hash parity are grounded separately in `A00-PG232-SUPPLIER-ORIGINAL-GRN-WAC-PROVENANCE-20261129.md`.

## Release state

No change to original registered 87 SQL, pinned proposed 145 SQL (target 232), installed Production 72, source manifest, SECURITY DEFINER, permissions, cloud CI protections, R2 credentials or Docker image. The existing SQL migration remains **NOT ADMITTED**, genuine A2 all-seven overall semantic signoff remains **HOLD**, A6 whole-V1 independent GO remains missing, independent encrypted database/private-media R2 GET/decrypt/restore and physical Android/scanner/printer/signing/merchant evidence remain **BLOCKED**. Main integration is source/QA engineering only, not a Production in-place deployment; no release-gate boolean is flipped.
