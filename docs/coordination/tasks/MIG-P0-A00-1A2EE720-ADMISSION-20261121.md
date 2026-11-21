# MIG-P0 Agent E — admission proposal (HOLD, 2026-11-21)

Reviewed combined SHA: `1a2ee720753e27a2ef364765137f3af497cf0674`; main: `bf792fff7ca4bcc079bc652b1770ef7f2d347340`. Task branch `task/agent-e-migration-admission-20261121`. The latest combined manifest now has 15 (not 14) unnumbered entries, including the new original cycle-count candidate. All 15 exact SHA256 values match. This includes the tracked-order SQL revision since yesterday. Agents A/B/C/D remote checkpoints 80dae369, cf52bde9, 276442be, dca007a2 are all ancestors of this exact combined source. A subsequent fetch confirmed the same main and combined heads; unpublished/new 20261121 agent work is not certified.

## Forward-only proposal
Machine-readable exact inventory: [manifest](MIG-P0-A00-1A2EE720-MANIFEST-CANDIDATE-20261121.json). The 87 registered SQL entries, 72 historical prefix bytes and six historical namespace collisions are verified. Proposed sequence is 087–101 on compatible existing ledgers, G10 102 then atomic derivative of 103, then exact 15 unnumbered entries in the A00 order, including sealed GRN, pack operations, loose sale, opening activation, original supplier return and cycle count. This is a dependency order, not authorization to allocate migration numbers. No canonical migration manifest or applied SQL was changed.

### Finance/A00 decision requested — exact 103 derivative
Original SHA256: `1e35d976c1379519cdb36a88bd56009572d07339253d3ac4f7b310ba5f662a96`; original bytes remain unchanged. [QA-only derivative](G10-103-ATOMIC-DERIVATIVE-QA-ONLY-20261121.sql): `47457a0fcdd58611ee49d7496a2a481df6281a2c66132deb848ef3f03b92144f`. Removes exactly the standalone BEGIN and COMMIT (15 bytes), nothing else. PG18 confirms original transaction escape; derivative preserves external advisory transaction lock through injected 22012 failure and rollback. 102 prerequisite SHA256 `dc0f0d48f002c349fba663bc4a9d7edc75e82dc907874bc6e68dab1f769e00dd`. Finance owner and A00: record explicit approval referencing both hashes, dependency order and original cash/refund/exchange evidence before any admission. No approval inferred from QA or prior G10 handoff.

## Executable QA (local server only)
- `node --import tsx --test tests/mig-p0-candidate-admission.test.mjs tests/mig-p0-readonly-installed-ledger.test.mjs`: 11/11 PASS.
- `MIG_P0_DISPOSABLE_QA=YES node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs`: 12 named PASS checkpoints and final PASS; disposable PG18 container cleaned. Test checks actual checkout SQL against pinned hashes before connecting. 72->87 populated real migrator, replay no-op, synthetic dump/restore, mid-migration rollback/retry, divergent 78-entry historical archive refusal, original 103 transaction escape, all 17 candidate DDL under one transaction with explicit division-by-zero failure/rollback, retry and commit, fresh 87 plus all 17 DDL. 87-entry ledger unchanged after candidate QA. New two-customer fixture and invoice customer snapshot checks; original historical invoice/line/payment/stock movement fingerprints plus receipt-linked serial unit/event/receipt-line fingerprints unchanged. Selected seven FORCE RLS tables, three NOLOGIN/nonprivileged roles, four direct-DML denials, four new protected command owners/SECURITY DEFINER/search_path/PUBLIC denial and app role membership denial passed. This is synthetic historical QA and selected ACL coverage, not exhaustive actual installed data/HTTP business certification.
- `NODE_ENV=test node --import tsx scripts/a00-inspect-deployed-ledger-readonly.mjs`: PASS on running compose production DB, 72 matching recorded, 87 source, 15 pending, zero unknown/mismatch, prefix PASS. Metadata SELECT inside READ ONLY transaction then ROLLBACK only. No live SQL apply.
- All six legacy Electronics 087–092 files match 095–100 candidate bytes; actual legacy archive SQL was exercised on a synthetic divergent 78-row ledger and the real migrator correctly refuses without changing fingerprints or ledger. Do not relabel rows, guess historical materialization or mark pending migrations applied. If a real divergent installation is identified, its actual ledger and schema/data evidence must inform an independently approved additive reconciliation bridge and separate upgrade QA before admission. No actual divergent installed target has been verified.

## Installation readiness matrix
| Target | Evidence | Status |
|---|---|---|
| Running ozzyl-billing-postgres-1 / ozzyl_billing | 72 exact checksums, no unknown/mismatch, 15 pending | Compatible prefix; HOLD |
| Stopped ozzyl-billing-local-postgres-1 | Docker metadata only; exited 4 days ago | UNKNOWN; do not restart |
| Stopped ozzyl-t4-pg and ozzyl-platform-postgres | Metadata only, ownership/relevance unknown | Operator classification required |
| Other installations/archived DBs | No signed complete inventory or authorized immutable copy | UNKNOWN |
| Synthetic fresh and populated canonical PG18 | Exact 17-candidate DDL, rollback/retry and selected parity/security PASS | QA-only |
| Synthetic historical Electronics 78-entry | Fail-closed with history intact | No approved divergent upgrade bridge |
| New unpublished A/B/C/D work | Not available in fetched refs | New exact hash and delta QA required |

## Remaining admission blockers
1. Finance and A00 exact-hash derivative approval; affected original financial settlement acceptance.
2. Operator provides installation register and explicit read-only evidence or immutable copies for every in-scope stopped/other installation; classify legacy PG16/platform DBs. Unknown history cannot be treated as empty. No stopped database has been started.
3. If a real divergent history exists, approve and test its additive bridge without changing recorded evidence.
4. A00 finalizes all A/B/C/D work, freezes exact SQL, independently reviews all protected commands and final business acceptance, then coordinates forward migration numbers. Rerun affected QA if hashes change; final real populated QA and admission/release gates remain separate.

No production migration, main merge, activation, deployment, production backup or checksum rewrite. No full unrelated regression run; change scope is admission QA and documentation only.
