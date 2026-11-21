# Agent E — all published pending migration batches, 2026-11-21

**HOLD — migration execution of 33 distinct candidate files verified across two separate disposable batches; not one integrated release.**

Baseline A00: 29e1e96e399acfbd005eda6eb8609e09a2311cf0. 87 registered, 21 A00 unnumbered plus G10 102/103 (23 baseline candidate files). Original 103 bytes preserved; temporary QA runner only uses the existing exact atomic derivative. [Pinned pending manifest](MIG-P0-PENDING-ABCD-BATCHES-20261121.json) adds 10 effective files, with exact per-file SHA256 and dependencies, from A 34920a27ef1c43ac7669d5a16d9a6fb49b6bc5fb, B a08d338aa13e298923e8bb8bdc70af5ce0c3075f, C 9e0d82288337fc76890eb1cb4fefca0cadbcbaa0, D c004629b940594b4e8719b874c442233c7dcdfd5. F review 4d11779b440be3777f96244e10df535e81d69345. All original registered and selected candidate hashes validated before any QA database access. No source migration registry edit or agent branch merge.

## Migration verification

| Batch | Added | Candidate count | QA ledger | Checkpoints |
|---|---|---:|---:|---:|
| Sealed | A five, C supplier cash settlement, D PCS quarantine | 30 | 117 | 15/15 PASS |
| Loose | B three (full return, supplier return, quarantine release), C and D | 28 | 115 | 15/15 PASS |

Unique union: 23 + 10 = 33, never installed as one schema. C/D and common baseline deliberately overlap, not additive test coverage. Both canonical runner rehearsals used isolated disposable PG18, explicit opt-in, pinned Git blob bytes, temporary QA-only filenames, no production environment DB URL. Fresh installation and populated 72 -> 87 -> respective QA ledger, original ledger exact checksums, rollback of final-file injected failure, deterministic retry, replay zero applications, conflict role failure, RLS/ACL checks and original customer/invoice/payment/stock/serial parity PASS. Both DB containers and runner temp trees cleaned, exit 0. New supplier cash writer is NOLOGIN/nonprivileged without ordinary-app membership; expected selected definer ACL and D/A evidence table FORCE RLS / app DML denial passed. Divergent archived SQL on synthetic 78-entry ledger is rejected unchanged; not an approved divergent upgrade. All 15 source/ledger/batch tests PASS.

Loose batch initially passed with two B files; B published a third inspection-release file on the subsequent fetch. Expanded 28-candidate run initially stopped at serial full-row fingerprint because two additive inspection columns were not yet accounted for. Adjusted the shape comparison to omit only the known new fields, with separate assertions that all new event/location/inspection links remain NULL, custody phase ORIGIN and no invented transfer event. Final rerun PASS. No original historical fields excluded. Sealed batch was executed before this additive B-only test change, with identical selected SQL and baseline bytes.

Commands:
- node --import tsx --test tests/mig-p0-candidate-admission.test.mjs tests/mig-p0-readonly-installed-ledger.test.mjs tests/mig-p0-pending-agent-batches.test.mjs
- MIG_P0_DISPOSABLE_QA=YES MIG_P0_QA_BATCH=sealed node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs
- MIG_P0_DISPOSABLE_QA=YES MIG_P0_QA_BATCH=loose node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs

## Concrete integrated admission blockers

A resolved the *previous* transfer/sealed-sale overlap using serial_p0_sealed_sale_transfer_compat_UNNUMBERED.sql on A00 21-schema base. The old serial_p0_sealed_sale_custody_UNNUMBERED.sql remains unchanged and explicitly excluded as superseded, not registered. New A sealed full return and B exact full/supplier/inspection return overlays share four CREATE OR REPLACE function identities:
- g16_restore_original_full_tracked_return
- g16_serial_location_event_guard
- g16_serial_unit_custody_guard
- g16_serial_verify_location_event

A/B must provide one reviewed successor with both sealed and loose return/inspection/transfer invariants; plain last-file ordering is unsafe. Do not run a combined batch until reconciled. E's new inventory and execution script prevent an ambiguous all-in-one mode. A00 should integrate C/D exact bytes with the reconciled A/B authority and freeze an updated manifest, then E reruns the exact complete schema. Agent F's independent SEC-P0-F-20261121-02 demonstrates accepted app-role manual ACTIVE drawer event without authenticated original adjustment provenance in the reviewed 21-schema. C's supplier cash settlement is a separate source-backed subtype and is not proof of closure of that defect. C/A00 must provide an original authenticated manual adjustment writer and F retest this exact boundary, including legacy. No strict inventory waiver or feature activation.

G10 Finance/A00 approval still not supplied by the reviewed artifacts. Preserve original 103 and the pinned atomic derivative; see previous E exact hash report. Running production ledger read-only 72/72 checksum match, 15 pending through 101 as of preceding audit; not freshly inspected in this run. Other installation register/authorized immutable histories absent. Do not start stopped production or local DBs merely to inspect. Final numbers, actual all-installation lineage, business/independent security acceptance and production admission remain A00/owner-dependent.

This is the migration rehearsal and dependency handoff for the cited source cutoffs, not final business or device acceptance. No production change, main merge, deployment, original file/checksum rewrite, or production backup.
