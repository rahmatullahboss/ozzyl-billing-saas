# A00 — Historical imported pack membership and Pharmacy GRN-cost admission preflight

**Date:** 2026-11-29. **Base Main:** `ab5dc45fe2abb8a19f87e7e18d142bf79745b0ba`.
**Task branch:** `task/a00-pg232-historical-import-preflight-20261129`.
**Change scope:** new read-only PostgreSQL 18 readiness diagnostics in `scripts/a2-historical-pack-admission-preflight.mjs` and `scripts/a2-historical-grn-cost-admission-preflight.mjs`, invoked by the existing isolated `scripts/a2-independent-sql-232-pg18-qa.mjs`. No edits to application, registered 87 SQL, pinned 145 proposed SQL, canonical admission manifest, R2 archive or Production.

## Historical sealed physical pack preflight

The read-only diagnostic scans only shop-scoped original `electronics_serial_pack_*` tables and original `electronics_serial_units`. It refuses to declare the restored candidate clean when:
1. A **SEALED BOX** has fewer/more current members than original capacity or members with mismatched product, GRN source or location.
2. A **SEALED CARTON** has incorrect child-box count or child box is opened or has mismatched original product, GRN source or location.
3. An original **sealed GRN pack event** has original serial units lacking persistent original membership rows (loose serials without sealed pack GRN events are not erroneously required to have pack memberships).
4. An attached member points to an opened/wrong box or has mismatched product/source/location.

The same SQL was evaluated on disposable `pg_temp` shadow relations, seeded with an originally valid carton containing one sealed box and two original serial units. Four transactionally rolled-back **synthetic imported legacy** corruptions were detected: deleted original member, detached sealed member, rebinding to wrong receipt, opened child while parent remains sealed. The script did NOT disable public production constraints or use external/customer data. It detects impossible historical state, **not** repairs imported corrupt data or certifies every old business event.

## Original GRN acquisition-cost readiness

The second read-only diagnostic scans `pharmacy_batches` and original `purchase_receipt_lines`: active lots without a source, a source missing/mismatched product/nonpositive units/null or negative original cost, and duplicate batch binding to the same original supplier GRN. Synthetic `pg_temp` original fixture (five units, original acquisition cost 500 minor) caught four rolled-back corruptions: source missing on active lot, NULL historical acquisition cost, wrong original product and duplicated original receipt-to-batch association. It **never** estimates missing cost from mutable WAC.

This is an admission guard for active/mapped historical stock only. A fully sold legacy lot with no source or historical COGS can still require separate reconciliation before returns are certified; this scan is not an exhaustive proof of original Cost-of-Goods-Sold parity.

## Actual disposable PostgreSQL18 test receipt

```sh
AGENT6_V1_DISPOSABLE_PG18=YES NODE_ENV=test node scripts/a2-independent-sql-232-pg18-qa.mjs
```

Exit **0** (~16.722 seconds):
- `A2_232_SEVEN_EFFECTIVE_SQL_CATALOG_PASS`: 7 final functions, 2 deferred, 2 pack guards.
- `A2_232_HISTORICAL_IMPORT_DETECTOR_PASS`: 4 synthetic imported pack corruptions detected; clean freshly migrated 232 candidate has zero anomalies.
- `A2_232_HISTORICAL_GRN_COST_DETECTOR_PASS`: 4 synthetic original-GRN cost anomalies detected; clean freshly migrated 232 candidate has zero anomalies.
- `A2_232_CANONICAL_PG18_PASS`: 87→231→232, late failure rollback, 232 replay, 87 exact historical hash preservation, restricted ACL/RLS.
- Disposable QA cleanup PASS.

The zero count refers to a **new isolated 232-schema database**, not the real live Production archive. A restored 72-schema source upgraded in an isolated environment must still be scanned before any release claim; live 72-schema does not yet contain these pack/Pharmacy tables. No independent final A2 semantic admission or A6 release certification granted. Mandatory physical Android/merchant and paired encrypted R2 restore gates remain HOLD.
