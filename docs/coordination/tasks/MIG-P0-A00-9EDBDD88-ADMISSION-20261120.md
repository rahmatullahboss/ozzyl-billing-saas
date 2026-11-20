# AGENT E — MIG-P0 all-installation admission proposal (HOLD)

Date: 2026-11-20 (Asia/Dhaka). Repository: rahmatullahboss/ozzyl-billing-saas.
Task branch: task/agent-e-mig-p0-final-20261120.
Exact reviewed application/SQL source: 9edbdd88fce13ac362f61c4bb40442ac2ecdcc10.
Fetched main: bf792fff7ca4bcc079bc652b1770ef7f2d347340.
A00 R2: 8c988db71b2b2e6ed90cd24231b83c7e1ca3bee0; restricted writer predecessor f30a212034ede3e4809223fd1bc5c44e2527de41.
Independent F checkpoint 82823123ec38e77ba92400d39d6ef47996eff79d reports HOLD; it is not a migration approval.

## Exact-source review and candidate admission

The isolated task worktree fast-forwarded the prior MIG-P0 audit checkpoint 55e532a2 to the A00 continuation.
Fetched STOCK-01 0526f1f1585f45ba912dd2bc8d52f3a39a00afe8, STOCK-02 e8be05048d2dae216893a3ad1673fead8360e21c, SERIAL-P0 e5f972040b6503a6f7ce51c12b80cad31bfb44d3, FIN-P0 955463650751aa85ef15f4c5a8e0488cc1be0663. Alternate overlapping STOCK-P0 3b73eaa58129dd9103cb6c7cc7be4f5137e29a27 remains outside selected A00 writer. Active A/B/C/D disposable QA containers were observed; no unpublished candidate is treated as final.
No application code, numbered SQL, candidate original bytes, schema manifest, installed checksum or flag was edited.

Machine-readable [manifest proposal and actual source SHA256 inventory](MIG-P0-A00-9EDBDD88-MANIFEST-CANDIDATE-20261120.json) contains all 87 explicit registered source filenames through 101; the 72-file main prefix is byte-identical; six original Electronics names 087–092 have exactly the same bytes as proposed 095–100. This mapping does NOT authorize relabeling an installed row. Actual divergent archive SQL at 4239a025faa9e9e6818e90a3f25969558723cbcf was applied in a synthetic database; the canonical migrator refused that 78-entry history, without changing the ledger or stored business fingerprints.

**Critical G10 finding:** unchanged candidate 103 contains standalone BEGIN and COMMIT. The canonical migrator uses a single transaction-scoped lock, executes each SQL file then inserts its checksum. An embedded COMMIT ends the outer transaction; PG18 reproduced the escaped DDL. Preserve original proposal bytes (1e35d976c1379519cdb36a88bd56009572d07339253d3ac4f7b310ba5f662a96). The narrowly pinned, QA-only derivative removes exactly these 15 bytes; SHA256 47457a0fcdd58611ee49d7496a2a481df6281a2c66132deb848ef3f03b92144f. This is not an admitted migration and requires Finance/A00 approval and original financial workflow proof. The source-only generator rejects changed input. 102 remains proposal SHA256 dc0f0d48f002c349fba663bc4a9d7edc75e82dc907874bc6e68dab1f769e00dd.

Proposed dependency order, **not number reservation**:
1. Canonical 72-prefix -> 087–101 only on compatible ledgers.
2. G10 102 -> reviewed atomic 103 derivative, if original financial owner approves.
3. G16 location -> active immediate sale -> Finance source guard -> tracked order.
4. Original GRN and opening certification.
5. Serial membership -> MUS serial piece counts -> restricted loose GRN.
6. Await final sealed pack, serial custody, all-money and remaining stock additions from A/B/C/D. Recompute hashes/topology and retest affected slices. Do not enroll any 104+ or bypass held 102/103.

## Executable certification evidence

- Fresh read-only running Docker audit: NODE_ENV=test node --import tsx scripts/a00-inspect-deployed-ledger-readonly.mjs. Exit 0; 72 recorded, 87 source entries, 15 pending, zero unknown, zero mismatched, prefix PASS. No production SQL apply, only metadata SELECT within READ ONLY and rollback.
- node scripts/mig-p0-candidate-admission.mjs --strict: expected exit 2 HOLD, not a false PASS; 87 registered, six collisions, 11 distinct ordered non-admitted candidates.
- node --import tsx --test tests/mig-p0-candidate-admission.test.mjs tests/mig-p0-readonly-installed-ledger.test.mjs tests/a00-electronics-mus-namespace-audit.test.mjs tests/cp80-forward-only-migrations.test.ts tests/a00-g10-candidate-namespace.test.mjs : 24/24 PASS.
- MIG_P0_DISPOSABLE_QA=YES node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs : exit 0, 11 named PASS checkpoints; dedicated PG18 container cleaned. Source/restore backup SHA256 synthetic receipts 2afdfbac3de7be5561e9631995a363728aab1fcd8a5722e4fda67bdb5f04141c and 5d93398bf82bceef85eb5ba1eb64311aebc05e80fc1956a4a5caed96cda3b6cd. These are disposable fixture receipts, NOT production backup receipts.
- 72 -> 87 actual canonical migrator 15 applied, 72 skipped, replay 0 applied. Two tenants, users, memberships, two original invoices/lines/payments/products and four stock movement rows verified by count and historical-column fingerprints. Mid-DDL failure rolled back and retry succeeded. Divergent six legacy SQL applied, 78 original rows rejected without mutation. Outer transaction escape reproduced.
- All 11 candidate DDL (using explicit QA-only 103 derivative) applied inside one transaction to restored populated canonical 87 DB; advisory lock preserved, rollback removed candidate relations and preserved historical ledger/fingerprints. Successful second apply verified selected seven FORCE RLS tables, three restricted NOLOGIN/non-super/non-BYPASSRLS/non-role/non-DB-creator roles, four negative ordinary app-role mutation ACL checks; same original ledger 87. Existing receipt-linked serial unit/event and receipt row fingerprints intact, no fake pack membership backfill. Fresh PG18 canonical 87/replay then 11 candidate DDL passes too.
- Reused supplied A00 source-equivalent authenticated G16/Finance 36/36, tracked 13/13, GRN 11/11, loose serial HTTP 8/8, focused serial/MUS 34/34, ACL 3/3; no application or candidate-original SQL changed here. No duplicate full test suite or production backup drill. The new fixture is synthetic and direct SQL setup is not HTTP business certification. No claim of all final candidate business workflows, all ACLs or installed-populated history.

## Installation readiness matrix

| Target | Verified evidence | Decision |
|---|---|---|
| Running ozzyl-billing-postgres-1 / ozzyl_billing | Fresh metadata-only 72/72 checksum match, 0 unknown, 0 mismatch, 15 pending through 101 | Compatible historical prefix; HOLD admission |
| Stopped ozzyl-billing-local-postgres-1 | Exited; no authorized original ledger/immutable volume-copy identity | UNKNOWN/HOLD; never start original |
| Active agent A/B/C/D PostgreSQL | Docker metadata only; agent-specific QA names, no cross-agent reads | QA fixtures, not certified installations |
| Stopped FIN/STOCK/agent01 QA instances | Container names/status only; no authorized ledger | QA scope unverified; no restart |
| ozzyl-t4-pg (PG16), ozzyl-platform-postgres (stopped) | Observed container metadata; application identity/ownership and installation relevance unverified | UNKNOWN; operator must classify and authorize if in scope |
| Other VPS, pilot/archived DBs, historical backup families | No complete installation register or access/identity evidence | UNKNOWN/HOLD |
| Synthetic canonical 72/87 and fresh 87 | Actual PG18 upgrade/replay/rollback and candidate DDL/selected security/row parity PASS | Source QA only |
| Synthetic old Electronics 78-entry | Actual archived SQL fixture, fail-closed preservation PASS | HOLD until approved additive bridge; no actual installation inferred |

## A00 admission decision

**HOLD / NO-GO.** Missing: operator-signed all-installation register and exact original ledger/order receipts; authorized read-only credentials or immutable copy for stopped/other relevant databases; ownership determination for legacy PG16/platform containers; if any actual historical divergent site exists, approved forward-only bridge and installed-data upgrade QA; Finance approval of wrapper-free 103 and full G10 cash/refund evidence; final A/B/C/D exact candidate hashes and independent full scope/security approval; actual final populated business invariants, including existing invoice/stock/serial/finance events on representative authorized histories. Do not claim all-installation certification from local Docker metadata or the one accessible running ledger.

No live SQL, feature activation, main merge or deployment. No production backup created. A00 exclusively owns migration number allocation and release.
