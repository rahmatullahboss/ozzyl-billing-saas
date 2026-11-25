# Agent 6 — Final PostgreSQL 18 migration package (A00 review)
**Date:** 2026-11-25
**Repository:** rahmatullahboss/ozzyl-billing-saas
**Base source:** 67a8c3e1a1eb7abcc3d609f804176d29475e7a70
**Branch:** task/agent6-final-migration-package-20261125
**Status:** ADMISSION_HOLD; only A00 may allocate production numbers, merge or deploy.

## 1. Implemented executable package
- The canonical src/migrate.ts and src/migration-manifest.ts are UNCHANGED. No competing migration runner/engine.
- scripts/agent6-final-migration-package.mjs verifies all 87 historical immutable migration SQL checksums, all 110 pinned candidate source hashes, and all 24 overlay source SHA-256/Git blobs.
- Exact forward manifest: docs/coordination/tasks/AGENT6-FINAL-MIGRATION-FORWARD-MANIFEST-20261125.json. Counts: original 87 + forward 134 = 221 ordered SQL files.
- Proposed forward numbering **102–235** is collision-free against the 87 canonical filenames. These are **proposed QA-only** names, not A00-reserved production identities. Old candidate filenames beginning 079/103 are source labels, not production migration numbers.
- Original overlay step23 repeated step19 after step20 overwrote the strict refund guard. A distinct forward step now uses sql/candidates/agent6_g16_post_funding_refund_guard_forward_successor_UNNUMBERED.sql; SHA-256: **3587029a73d1e3d550dfd969b5c215ec3736033da19554228cf2eb31a491e22e**. It requires the funded G10 pair and original cash witness and reinstates the full strict refund/physical payout source checks. Historical step19 is untouched.
- Six QA-only source files contain independent top-level BEGIN/COMMIT wrappers. Only in the newly compiled forward migration derivative, those six top-level wrappers are stripped, ensuring the **original migrator retains one PostgreSQL transaction**. Original SQL files/checksums are untouched. The new proposed derivative SHA-256 and source SHA-256 are BOTH pinned per entry. A00 must review derivative semantics before admission.

## 2. Reproduce and stage; no database contacted
Run from this checkout:

    node scripts/a00-warranty-final-overlay-readonly-preflight.mjs
    node scripts/agent6-final-migration-package.mjs
    node scripts/agent6-final-migration-package.mjs --stage=/tmp/ozzyl-agent6-review-20261125

The staging command materializes all 221 SQL files in a disposable /tmp directory and writes ordered-manifest.json. Neither production SQL namespace nor active runtime registry changes. NEVER directly install this QA folder into live production.

## 3. Actual disposable PostgreSQL 18 verification
The following commands reject inherited DB credentials, production mode and CI. Every test uses a labeled disposable PostgreSQL 18 Docker container and cleans up.

    AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs clean
    AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs upgrade72
    AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs upgrade87
    AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs early080
    AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs rollback
    AGENT6_FINAL_PG18_QA=YES node scripts/agent6-final-exact-pg18-qa.mjs

These run the original canonical src/migrate.ts from a *temporary, expanded QA-only manifest*. No secondary migration engine is created.

| Tested operation | Exact observed result |
|---|---|
| Clean PG18 installation | **221 applied; 221 ledger PASS** |
| Replay | **0 applied, 221 skipped PASS** |
| Docker restart + replay | **0 applied, 221 skipped PASS** |
| Recognized canonical 72-entry baseline | **149 applied; 72 skipped PASS** |
| Canonical full 87-entry baseline | **134 applied; 87 skipped PASS** |
| Historic 61 + independently applied 080 | **159 applied; 62 skipped PASS** |
| Force last SQL error on 87-entry upgrade | **all additions rolled back; old 87 rows preserved; legitimate retry PASS** |
| Original checksum tamper | **rejected before SQL PASS** |
| Numeric 087 competing filename | **rejected before SQL PASS** |
| PG18 pg_dump/pg_restore into separate disposable DB | **221 ledger rows and strict refund guard restored PASS** |
| Original funded warranty, equal/upgrade/downgrade/cash, role isolation, duplicate and rollback QA with new step23 | **PASS; old 87 ledger unchanged** |

These are **disposable QA results**, not a live release.

## 4. Authorized read-only installed-lineage observation
Run ONLY when authorized to inspect canonical local Billing Compose DB:

    AGENT6_INSTALLED_LEDGER_READONLY=YES node scripts/agent6-installed-lineage-readonly.mjs

Script verifies canonical Docker project label and executes a READ ONLY transaction. On 2026-11-25 14:31:51 UTC, actual canonical Billing production container had **72 installed / 87 registered expected**, **15 not recorded**, **0 unknown filenames**, **0 checksum mismatches**, **0 numeric collisions**. All 72 belong to the canonical first-72 set, although applied-at row order differs from manifest order. Machine-readable evidence: AGENT6-FINAL-INSTALLED-LINEAGE-EVIDENCE-20261125.json.

Separate default localhost ozzyl_billing DB inspection using node --import tsx scripts/a00-audit-local-migration-ledger.mjs found no schema_migrations table. That separate local DB is NOT the running canonical Docker installation and is NOT evidence of zero live migrations.

**External HOLD:** A00 must identify and audit **every** installation including alternate historical POSNEXT/Dealer/Electronics 087–092 lineages. Unknown/colliding/modified ledger identity must reject migration and receive an explicitly reviewed forward reconciliation. Never silently renumber, reset or overwrite installed history.

## 5. Existing automatic paired backup evidence
Read-only script scripts/a00-audit-backup-freshness-readonly.mjs returned FRESH_DB_MEDIA_RESTORE_MARKER: **27** logged restore markers; latest 2026-11-25T03:25:01.438Z, database encrypted R2 download checksum MATCH, isolated PostgreSQL restore and private-media restore evidence (1 media object; 1 active reference). No backup was initiated.

This is operational log evidence, NOT a substitute for confirming paired DB+private-media snapshot scope, backup freshness, permissions, recovery point and rollback rehearsal for **each affected live installation immediately before cutover**.

## 6. Deployment and rollback procedure — A00 ONLY, NOT executed
1. Freeze exact signed A00 source/SQL SHA, obtain Agent5 exact-SHA independent QA and finance/stock/serial/warranty signoffs; check active code branches and shared writers.
2. Collect and reconcile every installed ledger read-only. Check SHA-256, exact filename, old number collisions, incomplete namespace; HOLD for each incompatible installation.
3. A00 must approve the 134 proposed forward SQL SHA-256s (including six wrapper-free derivatives and the step23 distinct successor), choose/reserve collision-free numbering and dependencies, then **A00 alone** copies approved SQL into active sql/ and appends ordered filenames to the existing ONE canonical src/migration-manifest.ts. Historical 87 files never change.
4. On the **final approved exact SHA**, repeat risk-based native PostgreSQL18 and independent finance/physical/inventory/Warranty/browser QA; confirm provider, printer/hardware and merchant acceptance where relevant.
5. Before live cutover, freeze concurrent financial writers, verify existing automatic paired DB+private-media backup and independent restore scope, record pre-cutover ledger and source SHA, and agree recovery window. Only A00 may run production migrator and deploy.
6. Failure **before COMMIT**: migrator rolls back its single transaction; investigate and rerun only after corrective review. Do not adjust migration ledger by hand.
7. Failure **after COMMIT**: no invented down migrations, no mixing old executable with incompatible new schema, no truncation of audit/money/serial data. A00 must authorize tested forward correction or consistent paired DB+private-media restore using an approved automatic snapshot while handling post-snapshot writes.
8. Verify authenticated live tenant/role, billing, original finance, stock conservation, serial warranty/EMI, pharmacy, backup, merchant/device smoke; A00 signs explicit production admission.

## 7. Remaining blockers
- Read-only installed history for all external installations, not just one Billing Compose container.
- A00 approval of proposed 102–235 namespace and six wrapper-free derivative semantics.
- A00/Agent5 final integrated same-SHA release certification, inventory/finance/warranty acceptance.
- External provider/device/operator/merchant approvals and per-installation paired backup/restore acceptance.

**No production SQL, feature activation, deployment, manual production backup or destructive rollback was performed by Agent 6.**
