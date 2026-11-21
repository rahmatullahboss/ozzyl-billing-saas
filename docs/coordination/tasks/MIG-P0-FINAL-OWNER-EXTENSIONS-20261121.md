# Agent E — latest owner extensions, independent evidence and migration recovery

Decision: QA PASS / final admission HOLD. Canonical A00 e845609e6830de98d1ed33ac5bb9bbb88dfd6a43, unchanged at final fetch. A exact pack partial-return 667c9ca9, B eb289c3eb20bf8986205d0e5ead480c3b9794d84, C 6867aa6f27f1d76755c3ab70fa2cc83cb82571b6, D 050ddb724c66d1c7e55bb154ea6876564c3b9ab6, F d955f541c16b8394002a2f6d2e138e857b19e99b. C advanced by report/test-only commit after SQL rehearsal; exact SQL hash rechecked in new ref. Prior E canonical and pending extension results retained.

## Actual new execution

| Configuration | Candidates | QA-only ledger | Checkpoints |
|---|---:|---:|---:|
| Canonical + G10 + A partial return + C refund allocation + D disposal | 42 | 129 | 18/18 PASS |
| Canonical + G10 + B partial/repair/nonstock + C allocation + D disposal | 43 | 130 | 18/18 PASS |

45 distinct candidate files across two separate temporary schema sequences, not a single combined 45-candidate certification. Common coverage repeated. Both real canonical runner rehearsals exited 0, containers cleaned and temporary runner trees removed. Original registered 87 migration bytes remain unchanged. Source/ledger/inventory regression 19/19 PASS; final finance report-only pin test 2/2 PASS. Exact pinned order and source hashes in MIG-P0-FINAL-OWNER-EXTENSIONS-20261121.json. G10 original 103 wrapper-free derivative used only in QA. No final numbering or registration.

New common additive candidates:
- g16_original_return_payment_allocation_UNNUMBERED.sql fa78b8383efa22b811651b69870df9d46372052872e006df74c1b4eb099ea489
- g16_original_pcs_disposal_UNNUMBERED.sql d886d0fdf5e1ca5ada8e04711aafaca4b0c406884874ba92acb902ef050c3e49

Additional B-only serial_p0_g16_nonstock_disposition_UNNUMBERED.sql 8a8c9cbbc497f94f6bc40f9a2d969225487ef4b3fefa961c260ecdafff4300d7 follows exact loose partial-return and warranty repair. Historic serial fields for new disposition evidence remain NULL. Selected new catalog checks prove protected refund allocation FORCE RLS/app no DML, isolated NOLOGIN refund writer, exact selected signatures/owners/search paths, no PUBLIC EXECUTE, disposal executor-only versus authenticated app executable allocation/nonstock commands. This is migration scope, not full privileged-function behavioral certification.

New recovery checks: after entire upgraded populated synthetic candidate schema, pg_dump/restore into separate DB in the same disposable cluster, exact original/QA ledger and historical customer/invoice/payment/stock fixture fingerprint parity, canonical replay zero. Temporary last-file checksum alteration then causes canonical rejection; ledger and fingerprint unchanged, restore original bytes and replay zero. QA-only intentional alteration, never source or production bytes. Existing rollback/retry, unsafe role rejection, 087–092 historical collision denial, fresh install, original historical serial parity also PASS. Full cluster external backup restore or actual production data restore not asserted.

## Evidence now received

F d955f541 independently verified exact canonical 36 schema/runtime: 107 scoped HTTP/DB groups, both prior shift/drawer forgery reproductions denied, exact 35 SECURITY DEFINER catalog checks, 144 unit tests, 27 mocked browser cases and prior E 123 ledger rehearsal. Original strict function inventory remains failing on expanded catalog and four pre-existing postgres-owned helpers require owner review. No independent approval of post-canonical extensions, G10, full product, native hardware or production admission.

Finance C 6867aa6f reports legacy G10 atomic exchange lifecycle suite and exact E derivative rollback/retry PASS, 17/17 combined finance HTTP groups and 32/32 focused tests. Crucial explicit boundary: G16 ACTIVE exchange executor is not authorized for protected sale/return; no derivative admission approval, no broad grants or session-user bypass. Thus G10 physical replacement/exchange still HOLD even though legacy and migration transaction checks passed.

## What actually remains

A00/A/B must reconcile the four shared partial-return/custody function replacements into one owner-reviewed successor. A/B alternative variants never concatenated, preserving original protected evidence. A00 should integrate C/D and B disposition only after relevant dependencies, freeze canonical final source and manifest, obtain F exact post-merge catalog/body/runtime certification. F strict inventory and least-privilege ownership review genuinely outstanding. G10 requires ACTIVE original stock/finance authority and explicit approval. Operator complete installation register and authorized immutable/read-only historical evidence are still absent; stopped systems not started. Previous E read-only running production audit 72 matching/15 pending and zero mismatches is not repeated in this run; do not infer other histories. Divergent synthetic history fail-closed is not actual divergent upgrade admission. Final numbers belong to A00 after approvals.

Reproduce:
- MIG_P0_DISPOSABLE_QA=YES MIG_P0_QA_BATCH=latestPack node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs
- MIG_P0_DISPOSABLE_QA=YES MIG_P0_QA_BATCH=latestRepair node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs
- node --import tsx --test tests/mig-p0-candidate-admission.test.mjs tests/mig-p0-readonly-installed-ledger.test.mjs tests/mig-p0-pending-agent-batches.test.mjs tests/mig-p0-canonical-expanded-inventory.test.mjs tests/mig-p0-final-extension-inventory.test.mjs

No production mutation, deployment, main merge, installed checksum rewrite, historical imputation or approval fabrication.
