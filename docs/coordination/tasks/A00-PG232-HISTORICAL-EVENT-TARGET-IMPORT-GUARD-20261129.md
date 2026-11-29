# A00 — Imported pack event-target provenance (PG232 read-only admission)

**Date:** 2026-11-29. **Base GitHub Main:** `9b81eaeb356f5685ca83bf99ca1178de79da6197`.
**Task:** `task/a00-pg232-historical-event-target-20261129`.
**Source scope:** `scripts/a2-historical-pack-admission-preflight.mjs` only; no runtime `src/`, SQL, manifest, historical installed receipts, frontend or Android change.

## Reproduced defect before correction

An imported `electronics_serial_pack_containers.last_event_id` or `electronics_serial_pack_memberships.last_event_id` can refer to an unrelated event **within the exact same shop, product, original receipt and valid event kind**, yet the previous diagnostic checked only event existence/product/GRN and certain sealed state transitions. A borrowed event's `affected_container_ids`/`affected_unit_ids` did not contain the target.

Added two `pg_temp` corruption fixtures: unrelated box and unrelated Serial unit. Before diagnostic correction:

```sh
AGENT6_V1_DISPOSABLE_PG18=YES NODE_ENV=test node scripts/a2-independent-sql-232-pg18-qa.mjs
```

Exit **1** with `Detector missed imported legacy anomaly: wrongPackLastEventProvenance` after the original seven-function/catalog PASS; disposable PostgreSQL 18 cleanup PASS.

## Correction and positive evidence

The same query generator now selects each container ID or member unit ID and verifies that the joined immutable original last event's `affected_container_ids` or `affected_unit_ids` actually contains that **exact target**. Tests use original event arrays in the clean temporary GRN fixture and 10 rolled-back corrupt imported-history attempts, including same-shop/product/receipt borrowed event-link cases.

Affected existing original source tests and results:

| Test | Result |
| --- | --- |
| `AGENT6_V1_DISPOSABLE_PG18=YES NODE_ENV=test node scripts/a2-independent-sql-232-pg18-qa.mjs` | exit 0; seven effective functions and ACL; 87→231→232 atomic rollback/replay; 10 legacy pack corruptions detected; 8 cost anomalies detected; disposable cleanup PASS |
| `NODE_ENV=test A00_PACK_EVENT_LINK_QA=YES node scripts/a3-232-g16-business-qa.mjs sealed-transfer` | exit 0; original authenticated 3/3; genuine 13-unit original sealed GRN, transfer and return; real event-target links PASS |
| `NODE_ENV=test A00_PACK_EVENT_LINK_QA=YES node scripts/a3-232-g16-business-qa.mjs tracked-mixed` | exit 0; original authenticated 3/3; original damaged Nonstock opening + approved mixed partial deferred and runtime-role guard receipts PASS; event-target links PASS |
| `A00_REAL_PRODCOPY_QA=YES NODE_ENV=test bash scripts/a00-production-copy-offline-232.sh` | exit 0; 103 historical data tables parity, live 72→disposable 232, 160 migration rollback, replay and ACL PASS; Production untouched |

**Important boundary:** this closes a specific *read-only import-admission detector coverage* gap; it does **not** prove that any customer's actual imported detached/malformed pack set has been repaired. Production's 72 schema does **not** contain the new pack tables; zero anomalies after applying them to its isolated clone are therefore expected and not authentic historical imported-pack evidence. No alternate SQL was appended, no historical costs invented, no Production DB, stock or Finance write occurred.

The seven excluded SQL alternatives and independent A2 semantic signoff remain **HOLD** until complete original-business and SQL exception proof. A6 whole-V1 certification is still **NO-GO**; independent encrypted R2 byte restore, real Android hardware, merchant-witnessed stock and signing remain external prerequisites.
