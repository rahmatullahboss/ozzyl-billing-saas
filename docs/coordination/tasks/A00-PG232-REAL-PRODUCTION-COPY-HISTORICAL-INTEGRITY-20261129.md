# A00 — Actual Production-derived 72→232 isolated PG18 historical-source admission verification

**Date:** 2026-11-29. **Base Main:** `ea29839ac3a1fd8f240db91e06e47099ab6e5fd6`.
**Task:** `task/a00-pg232-realcopy-historical-integrity-20261129`.
**Change:** reuse existing historical pack/GRN source query bytes through pure exported read-only SQL generators and invoke them in the already accepted real-production-copy PostgreSQL 18 disposable RAM clone workflow. No runtime, historical 87 SQL, pinned 145 proposed SQL, release flags, Docker build, R2, Android, customer writes or Production migration changes.

## Reused exact queries, no duplicated semantic oracle

- `a2-historical-pack-admission-preflight.mjs` exports `historicalPackScanSql('public')`, and its synthetic and original-client scanner call exactly that SQL.
- `a2-historical-grn-cost-admission-preflight.mjs` similarly exports `historicalGrnCostScanSql('public')`.
- `a00-production-copy-historical-sql.mjs --sql` emits only `BEGIN TRANSACTION READ ONLY`, the two embedded queries and a JSON of **aggregate category counts**. `--verify` validates the full fixed name schema, nonnegative integer counts and **zero findings**. It never exports customer IDs, monetary values, archive contents or original rows.
- `a00-production-copy-offline-232.sh` runs this read-only scan **on the network-none, tmpfs-only disposable PG18 clone after source-exact 72→232 transactional upgrade**, while keeping live source DB strictly read-only. It fails release QA on any nonzero imported-source anomaly and preserves original row-hash, historical ledger, checked definer/RLS and cleanup assertions.

## Actual original-data evidence

```sh
A00_REAL_PRODCOPY_QA=YES NODE_ENV=test bash scripts/a00-production-copy-offline-232.sh
```
**Exit 0** (~11.786s). Markers:
- `A1_REAL_COPY_160_ATOMIC_SCHEMA_LEDGER_AND_ROWS_ROLLBACK_PASS`
- `A1_REAL_COPY_EXACT_232_LEDGER_HASHES_PASS`
- `A1_REAL_COPY_REPLAY_ZERO_PENDING_PASS`
- `A1_REAL_COPY_ORIGINAL_PACK_GRN_IMPORT_INTEGRITY_PASS` — **5 pack + 4 Pharmacy original-cost categories, actual Production-derived data, zero anomalies**.
- `A00_REAL_PRODUCTION_COPY_72_TO_232_DATA_COMPAT_PASS`: **103 original data tables**, original rows unchanged, effective narrow ACL/RLS true, original live ledger remained 72 and clone 232.
- `A00_PRODCOPY_CLONE_CLEANED`.

All seven original source files are still unadmitted. This real-data read-only scan is materially stronger than zero findings on an empty synthetic database, but as the present live 72-schema has no Pharmacy lot/Serial pack tables, absence of anomalies in these newly created tables **does not** prove imported legacy V1 pack/GRN fidelity in a future restore containing those tables, nor original approved-writer same-XID semantic behavior. It also does **not** substitute for encrypted independent R2 DB+media byte restore, exact-candidate restored-app authenticated smoke, recovery RPO/RTO, independent A2 whole semantic approval, A6 final certification, or physical Android/merchant acceptance.

## A2 separate exact-SHA source review

A2 checkout at exact `f2c773b6470e4e3769b0e6d6123f256f6cffee2d` independently reran the changed real-copy QA (exit **0**, ~10.689 seconds) and a separately invoked A2 source reviewer returned **scoped PASS** for shared SQL generators, read-only clone execution, complete count-shape validation, original 103 data table parity and cleanup. **Full A2 seven-alternative semantic admission remains HOLD.** Because actual live 72-schema did not contain pack/Pharmacy lot tables, finding zero anomalies in the new empty 232 tables does not prove absence of malicious malformed historical imports; future imported data must be independently reconstructed and reviewed. Exact restored-app authenticated byte-based R2 recovery and physical acceptance remain pending.

No additional backup performed; no Production write and no infrastructure cutover.
