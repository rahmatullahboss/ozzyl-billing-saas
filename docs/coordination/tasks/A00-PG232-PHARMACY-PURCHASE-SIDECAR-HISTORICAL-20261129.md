# A00 — Historical Pharmacy PURCHASE COGS sidecar admission

**Date:** 2026-11-29. **Base:** `e1ea807a0f5cef8421f80258069ec2c39cd68a43`. **Task:** `task/a00-pharmacy-purchase-sidecar-20261129`.

## Reproduced fail-open case — detector, not production runtime

The original `cogs_record_stock_movement` on effective proposed PG232 treats a genuine pharmacy `PURCHASE` as an **inventory acquisition**, not recognized `SALE/DAMAGE/SUPPLIER_RETURN` COGS. Original sidecar may have `cost_minor=NULL`, `unknown_reason='NON_SALE_PURCHASE_ASSET'`, and must reference the immutable original GRN; this is legitimate and must NOT be filled from mutable WAC.

A preexisting/imported `PURCHASE` sidecar that instead carries a fabricated **non-null recognized COGS amount** or claims an explicitly **unproven original receipt source** must stop historical Finance/COGS admission. The existing scanner validated original GRN IDs and unknown SALE/DAMAGE/SUPPLIER_RETURN COGS, but did not detect these additional wrong `PURCHASE` sidecar accounting states.

Added two `pg_temp` tamper fixtures and ran the existing disposable PostgreSQL 18 QA **before correction**:

```sh
AGENT6_V1_DISPOSABLE_PG18=YES NODE_ENV=test node scripts/a2-independent-sql-232-pg18-qa.mjs
```

Exit 1 with `Missed imported original GRN ambiguity: pharmacyPurchaseSidecarMalformed`; real SQL source/catalog and disposable cleanup were unchanged.

## Narrow correction and execution

The original shared read-only `historicalGrnCostScanSql()` now emits `pharmacyPurchaseSidecarMalformed` when a Pharmacy `PURCHASE` record contains non-null `cost_minor` or `unknown_reason` other than `NON_SALE_PURCHASE_ASSET`. It continues to accept the original verified purchase sidecar carrying NULL cost and legitimate original receipt. The real-production-copy verifier's exact JSON-shape contract is updated from **7 to 8** Pharmacy categories; no parallel weaker SQL query was introduced. Two new rolled-back synthetic cases bring Pharmacy anomalies detected from **8 to 10**.

| Executed test | Result |
| --- | --- |
| PG18 A2 canonical disposable script above | exit 0; 232 ledger; atomic failed-step rollback/replay; 10 pack and 10 Pharmacy historical tamper cases PASS; seven effective SQL owners/ACL and 15 RLS PASS |
| `NODE_ENV=test A00_G16_232_PHARMACY_ORIGINAL_COST_QA=YES node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs` | exit 0; original authenticated 8/8; GRN cost 500 minor vs posted WAC 543 minor; real original GRN source, manufacturer, FEFO, tenant, replay PASS |
| `A00_REAL_PRODCOPY_QA=YES NODE_ENV=test bash scripts/a00-production-copy-offline-232.sh` | exit 0; 103 original tables intact; 72→232 disposable upgrade, 160 late-failure rollback, replay, 6 pack + **8 Pharmacy** read-only categories; source Production unchanged |

No `src`, actual PostgreSQL SQL migration, installed 72 migration ledger, proposed 145 hashes, provider, production Finance/Stock or customer data was changed. This is **historical admission readiness** only; the current Production 72 database has no new Pharmacy source tables. A genuinely imported legacy dataset with unknown original cost still requires operator/source reconstruction, no WAC guess. Independent A2 complete seven-alternative admission and A6 full V1 release remain **HOLD/NO-GO**; no Docker deployment.
