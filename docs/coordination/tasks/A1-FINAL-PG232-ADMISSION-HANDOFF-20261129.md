# A1 — PostgreSQL 232 engineering review and A00 admission handoff

Date: 2026-11-29 Asia/Dhaka.
Fetched origin/main: `41c318ade4f84894dd54f41f8f8e325c68b3e2ba`.
Task: `codex/a1-final-pg-migration-20261129`.
Decision: **REVIEW_ONLY / ADMISSION_HOLD / productionSqlAuthorized=false**.
Scope: A1 migration engineering, not A00 admission or Agent5 independent V1 certification.

## Exact package identity

Existing authoritative review-only packet (unchanged):
`docs/coordination/tasks/A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json`
SHA256 `750411e0bb80665cb8487f9f6260046ff8db6472f0eb1e748f9a021888ceabc6`.
Contains every registered filename, source path, SHA256 and every forward source path, source SHA256, staged SHA256, order and proposed name. 87 registered through 101; 145 proposed 102–246; all 232 unique staged hashes, source paths and filenames. 246 source `sql/review/a00_g11_marketing_scoped_owner_acl_UNNUMBERED.sql` SHA256 `69c10cd1389bad252e16823c47bf552e3cc5904f3c7f7746b670c5635e8571b3`. No historical SQL, candidate SQL, canonical registry or application source edited. QA script final SHA256 `618cd160762fde8c514fee5b314dc914dbab7d6c370aa3b9ba7808af885d8746`.

## New actual A1 verification

1. `node scripts/a00-g11-owner-232-review-package.mjs` exit 0: 87 historical and 145 forward source hashes pinned, provisional 246 included, admission HOLD.
2. Unmodified `env A00_REAL_PRODCOPY_QA=YES NODE_ENV=test bash scripts/a00-production-copy-offline-232.sh` exit 0: actual 72→232, original 103 public data tables verified, selected effective ACL/RLS, live ledger still 72, cleanup.
3. `env AGENT6_MIGRATOR_DISPOSABLE_QA=YES NODE_ENV=test node scripts/agent6-final-migrator-pg18-qa.mjs populated232` exit 0 (18.596s). Initial run failed at dependency import (missing pg in new worktree), fixed with lockfile-pinned offline npm ci (333 packages; no CI). Canonical runner: 72 applied, forced 160-step rollback, successful 160 applied/72 skipped, subsequent replay 0 applied/232 skipped, original 9 groups/2 synthetic tenants preserved, disposable restore, G11 scoped owner authority and effective mixed return/refund guard provenance, cleanup.
4. Extended the existing real-production-copy QA script only; final invocation exit 0 (11.247s). Compare ordered registered array with canonical TS registry; verify forward numbering, ordering, source identity uniqueness, and every staged SQL SHA256. Compare all 72 installed and all 232 post-upgrade filename/checksum pairs byte-for-byte with manifest-derived expected ledger. Inject exception after all 160 pending steps; verify original schema-only dump fingerprint, exact 72 ledger and original 103 data-table fingerprints after rollback, then successful upgrade, exact 232 ledger, zero pending (QA replay eligibility), original data parity, selected effective ACL/RLS and unchanged live ledger. Canonical executable replay is separately tested in item 3, not claimed to execute inside the network-none real clone. No customer data written to host archive or printed; only SQL package and checksum lists staged. Clone network none, tmpfs, removed on exit.
   Receipts:
   - A1_REAL_COPY_160_ATOMIC_SCHEMA_LEDGER_AND_ROWS_ROLLBACK_PASS
   - A1_REAL_COPY_EXACT_232_LEDGER_HASHES_PASS
   - A1_REAL_COPY_REPLAY_ZERO_PENDING_PASS
   - A00_REAL_PRODUCTION_COPY_72_TO_232_DATA_COMPAT_PASS originalDataTablesVerified=103 originalDataPreserved=true effectiveACL_RLS=true liveLedger=72 cloneLedger=232 productionSql=false
   - A00_PRODCOPY_CLONE_CLEANED
5. git diff --check PASS; no runtime or SQL changes. No production migration, no new backup, no CI, no merge.

## Reused evidence, source identity independently checked

`git diff --exit-code <SHA> HEAD -- src sql web shared android docs/coordination/tasks/A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json` returned exit 0 with no output for each SHA below. These are prior scoped test receipts, not new executions:
- a0c683b748f3ff657f1f13dbd665bc7f98659e51: A00-232-ORIGINAL-AUTH-G16-EFFECTIVE-WRITERS-20261129.md: G11 27/27, original sealed/loose returns 11/11; later step 138 replaces step 134 dispatcher; selected effective refund guard.
- 890394883c57139a37f136e58060862e49192bb2: A00-232-PHARMACY-ORIGINAL-GRN-FEFO-COST-20261129.md: 8/8 original authenticated cases, GRN cost vs WAC, tenant/role/replay.
- 87509e92789e4e2e602da2e5cf757b87e9ee484e: A00-232-ORIGINAL-FINANCE-DEFERRED-REFUND-20261129.md: funded warranty 6/6, original cash/zero-backed, COGS salvage provenance, adversarial four methods, payoutless and forged G10 denial, same-transaction rollback. Specific 236 selector concern not reproduced under final transaction fence.
- f84dd32ca48d6592baf7b39876565e9d4f209e61: A00-G11-AGENT5-ORIGINAL-FOUR-232-QA-20261129.md: 32/32 across four original suites. Not whole-V1 independent certification.
- A00-G11-OWNER-SCOPED-232-ACCEPTANCE-20261129-BN.md: prior owner-attested canonical installation scope, scoped view in 100 used by 246, revoke global shops/memberships SELECT, no provider activation. Real-copy ACL/RLS checked afresh.

## Omitted Serial/Custody/COGS: disposition and residual differences

Do not append historical alternatives as a blanket fix or modify a pinned SQL file. Existing crosswalk A00-231-UNIQUE-SOURCE-AND-REMAINING-REVIEW.md and AGENT6-230-G12-CUSTODY-FOLLOWUP-20261127.md establish earlier effective-catalog differences. A1 reviewed these and the later 232 authenticated evidence. Distinguish scoped supersession from exhaustive equivalence. The following seven remain excluded from the 145 proposed sequence; final individual semantic approval is OPEN.

| Omitted alternative | Engineering disposition / residual test |
|---|---|
| a00_sealed_loose_return_compat_UNNUMBERED.sql | Scoped supersession: final step 138 dispatches per invoice line, original 11/11 and effective function proven. Missing old internal helper is not itself defect. Explicit edge cases involving malformed original pack and cross-tenant linked evidence remain individual signoff. |
| agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql | Partial successor: original GRN vs WAC 8/8, persisted salvage evidence. Do not infer every historical missing-cost transition equivalent; test absent/ambiguous cost, mixed split and once-only recovery under full 232. |
| serial_p0_g16_exact_partial_return_UNNUMBERED.sql | Structural successor g16_serial_combined_partial_line_complete + active evidence guard; prior exact repeated partial evidence. Missing old history/line guard names require original exact serial identity, wrong-original/same-XID count and repeated partial negative verification. |
| serial_p0_g16_nonstock_disposition_UNNUMBERED.sql | Existing final custody/disposal writers and prior tracked/immediate evidence. Verify once-only disposal, foreign original, wrong state and rollback in final packet. |
| serial_p0_joint_nonstock_disposition_UNNUMBERED.sql | Existing mixed salvage and cost provenance evidence; joint transaction/replay and missing/unknown historical cost need individual final classification. |
| serial_p0_joint_partial_nonstock_UNNUMBERED.sql | Later combined and mixed deferred line guards exist. Explicitly challenge wrong original line/event, duplicate serial/disposition and incomplete mixed partitions at commit; missing old joint trigger name not proof of defect. |
| serial_p0_sealed_sale_custody_UNNUMBERED.sql | Scoped supersession path demonstrated by original sealed/loose 11/11 and prior sealed carton transfer. Exceptional historic sealed membership and detached/partial pack conservation require individual signoff. |

No newly reproduced SQL product defect in A1's targeted migration runs. Unresolved behavioral differences are verification holds, not seven proven product bugs. Only if a focused negative case reproduces a gap, A00 should reserve a new additive successor, prove test-first failure and corrected pass, regenerate review packet with old hashes unchanged and rerun affected QA. 246 remains provisional. Do not claim semantic completion on catalog name matching alone.

## Risks / rollback

- High: unadmitted SQL, role/SECURITY DEFINER paths, noncanonical or stale installed ledger, unknown installation lineage, concurrent DDL or new writes, unexpected row/data transforms, stock/cost/refund provenance. Hold before application on any hash, order, row, ACL, lineage, review or recovery mismatch.
- Precommit: canonical runner transaction + advisory lock; injected last-step failure proves rollback on both real clone and synthetic canonical runner. Stop on first actual error; do not disable guards or manually advance ledger. Recheck exact installed hashes and data before any retry. Real production-copy test used a single psql transaction, not the executable canonical runner.
- Postcommit: do not delete migration ledger, replay historical SQL, reverse money/stock events or run generic down migrations. A00 must have qualified existing scheduled encrypted DB+private-media backup and validated restore/forward-repair plan; choose controlled restore only with preservation/reconciliation of intervening customer writes. A single-transaction rollback proof does not prove safe postcommit reversal. No new production backup in A1.
- Operational: real clone snapshots current DB, not concurrent cross-service consistency or off-host inventory/media restoration. Existing owner-attested installation census should be freshly revalidated by A00; no separate production mutation, new operational credentials, device/provider activation or cutover in A1.

## A00 action

Review task diff and exact candidate SHA; preserve existing review-only manifest and original SQL. Obtain individual seven semantic dispositions and independent final exact-SHA Agent5 acceptance, verify installation lineage and number reservation, confirm qualified recovery and applicable merchant/hardware/operator acceptance. Do not register, deploy or apply 145 proposals based solely on this engineering handoff. If Main changes in SQL/app, re-pin and re-test relevant source. A1 does not approve the migration.

