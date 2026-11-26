# Agent 6 — Final canonical migration admission packet (A00 review only)

**Date:** 2026-11-26  
**Target application source:** b0ebb2b31cf3b5c23ab1cb12f340e20af13f9572  
**Agent branch:** task/agent6-final-canonical-admission-lineage-20261126  
**Decision:** ADMISSION_HOLD — no live SQL or deployment. **Only A00 integrates and admits migrations.**

## Immutable source and dependency manifest

Preserve the existing AGENT6-FINAL-MIGRATION-FORWARD-MANIFEST-20261125.json and the single canonical src/migrate.ts + src/migration-manifest.ts. They contain 87 original registered, checksum-pinned SQL files and 134 proposed forward (110 pinned candidates, 24 overlays), total 221; candidate namespace 102–235 is **not reserved/production admitted**. All original SHA-256 checksums, six wrapper-free derivative source checksums and the distinct step-23 refund-guard successor are unchanged. Never replay duplicate original step 19 as a separate same-named migration.

Existing disposable PG18 clean/upgrade72/upgrade87/early080/replay/rollback/populated72 + restore evidence is retained, not rerun by this task. Last authorized canonical Compose read-only ledger observation: 72 installed / 87 expected, 15 pending, 0 unknown, mismatched or colliding files, observed 2026-11-25T14:31:51.997Z. This is one installation only.

## New executable admission controls

- **scripts/agent6-export-lineage-readonly.mjs** captures per-installation filename/checksum/baselined rows within an explicitly authorized Docker Compose installation using a PostgreSQL READ ONLY transaction and prints JSON. No customer or finance rows.
- **scripts/agent6-reconcile-installations-offline.mjs** validates complete roster, timestamps, all registered checksums, unknown/duplicate/missing identities, numeric collisions, historical prefix and only the canonical 065+080 exception. It hard-blocks observed unadmitted 102–235 sources, and its successful result still states A00_REVIEW_HOLD_NO_PRODUCTION_SQL.
- **tests/agent6-reconcile-installations.test.mjs** covers synthetic valid/invalid lineages and collision/skip/security negatives.
- **tests/agent6-forward-manifest-contract.test.mjs** binds to the real 87+134 immutable proposal, derivative identities and no-admission rule.
- The **business72** mode of **scripts/agent6-final-migrator-pg18-qa.mjs** now runs a read-only source COGS/nonstock salvage SQL query against the full 221 numbered schema and invokes the existing provenance classifier tests. The real PostgreSQL18 run also verifies the actual restricted `ozzyl_app` query, denies migration-control table reads and denies `SET ROLE ozzyl_cash_refund_executor`. This is schema/predicate and restricted-role proof, **not** an invented positive physical salvage transaction or a full independent final security certification.

## Newly executed QA (isolated source-only checkout)

| Check | Actual result |
| --- | --- |
| node --test tests/agent6-reconcile-installations.test.mjs | 6/6 PASS |
| node --test tests/agent6-forward-manifest-contract.test.mjs | 3/3 PASS |
| node --check scripts/agent6-reconcile-installations-offline.mjs | PASS |
| node --check scripts/agent6-export-lineage-readonly.mjs | PASS |
| node --check scripts/agent6-final-migrator-pg18-qa.mjs | PASS |

The 9 new tests ran both in an isolated source QA copy and the exact application task worktree, with the committed 111,917-byte forward manifest. **New disposable PostgreSQL 18 evidence against tested application commit `4e3f418f6bf6f67c01128646a766b50f9c60e78b`:** `AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs business72` exited **0**. Baseline 72 applied; forward upgrade **149 applied / 72 skipped**, final **221** entries; replay **0 applied / 221 skipped**. `AGENT6_NUMBERED_221_COGS_SALVAGE_SCHEMA_AND_CLASSIFIER_PASS`, `AGENT6_NUMBERED_221_COGS_RESTRICTED_APP_AND_MIGRATION_DENIAL_PASS`, `A00_NUMBERED_221_AUTHENTICATED_CASH_AND_ZERO_BACKED_PASS` and `A00_NUMBERED_221_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS` all present. The labeled PostgreSQL18 container was removed (`AGENT6_CANONICAL_DISPOSABLE_DESTROYED`). These tests do **not** prove an actual positive persisted `NONSTOCK_SALVAGED` / `RETURNED` provenance pair.

## Additional 221-schema positive-salvage acceptance blocker (2026-11-26)

A noncommitted, isolated **diagnostic** copy of the existing Agent-A sealed-sales fixture was adapted **only in the disposable QA worktree** to expect 221 ledger entries and, after the existing positive salvage receipt, assert the original COGS source. The canonical 72 -> 221 migration, replay, COGS schema/classifier/ACL and authenticated Warranty/Cash checks all passed first. This supplementary legacy fixture **failed before reaching the salvage case**, at its *paid tracked mixed partial return* (original source line ~792): expected idempotent HTTP 200/201, received **409/409 G16_PARTIAL_RETURN_REFUND_INVALID**. The Docker QA container was destroyed. This test is **NOT positive salvage proof**, and its failure does not establish by itself that a current supported UI flow is defective; the fixture is older than the final financial guards.

Source review identifies a concrete suspect for independent Agent 3/A00 reconciliation: proposed forward **232** (source sql/candidates/agent3_g16_same_tx_funded_cash_downgrade_UNNUMBERED.sql, function public.g16_apply_original_partial_return), around source line 91, selects refund_records with method='EXCHANGE_CREDIT' but its following validity predicate allows CASH/MANUAL_BANK/MANUAL_MOBILE. Verify the **actual effective final function** via pg_get_functiondef on disposable 221 schema, and reconcile it with current owner-approved partial refund authority and fixture before proposing an additive source-corrected forward derivative. **Do not weaken actual cash, branch, shift, posted refund, tenant or role guards, edit 87 historical SQL/checksums, or silently amend the 221 proposal.**

**Disposition:** Mandatory positive original-salvage-to-COGS demonstration remains OPEN. A00/Agent3 to determine fixture-contract mismatch versus genuine live-path defect with authenticated latest-finance acceptance; Agent6 migration admission must HOLD either way until covered.

## All-installation read-only lineage reconciliation

The intentionally incomplete template AGENT6-ALL-INSTALLATIONS-ROSTER-TEMPLATE-20261126.json has inventoryDeclaredComplete=false. The owner/A00 must enumerate every canonical and alternate POSNEXT, Dealer and Electronics installation; an absent installation cannot be inferred from one healthy canonical ledger. Operator must verify local host/project/container identity and capture the ledger on **each authorized installation**:

    AGENT6_READONLY_CAPTURE=YES node scripts/agent6-export-lineage-readonly.mjs INSTALL_ID CONTAINER_NAME COMPOSE_PROJECT

Save each JSON result inside the selected roster directory under its evidenceFile name; keep the operator's host and container audit separately. After the installation list is genuinely complete, set inventoryDeclaredComplete=true and execute:

    node scripts/agent6-reconcile-installations-offline.mjs /path/to/complete-roster.json

A nonzero exit, missing or stale snapshot, unknown filename, checksum mismatch, legacy version collision or history gap is **HOLD**. No automatic ledger edits, renumbering or guessing a bridge. The local aggregate results never replace signed/verified actual installed rows. A synthetically filled roster is not live evidence.

## Required A00 pre-admission verification, on the exact final source

    node scripts/a00-warranty-final-overlay-readonly-preflight.mjs
    node scripts/agent6-final-migration-package.mjs
    node --test tests/agent6-reconcile-installations.test.mjs tests/agent6-forward-manifest-contract.test.mjs
    AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs business72
    AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs rollback
    AGENT6_FINAL_PG18_QA=YES node scripts/agent6-final-exact-pg18-qa.mjs

A00 must review the exact 134 forward SQL hashes and order, the six transaction wrapper derivatives, distinct step-23 prerequisite and registration identities, and independently exercise restricted app/writer role negatives, tenant/RLS and immutable original COGS/finance/stock/serial lineage in disposable PG18. Owner-role COGS query success is not proof of scoped app-role access. Actual positive/negative provenance of NONSTOCK_SALVAGED and original RETURNED source under the 221 schema must pass before admission. The existing app role must never gain schema_migrations grants or owner migration credentials.

## Rollback contract

**Before COMMIT:** one original canonical advisory-locked transaction rolls back all new DDL and ledger insertions; preserve the original 87 SHA-256s and investigate before any reviewed retry. No direct ledger manipulation.

**After COMMIT:** no destructive down migrations, deletion of immutable invoice/finance/physical custody events, resetting ledger or mixing incompatible application binaries. A00 selects either an independently tested forward correction or a consistent paired database + private-media restore from the approved existing automatic encrypted snapshot. Account for post-snapshot writes and agree the recovery window; freeze live writers for the authorized cutover.

**Live admission prerequisites:** A00 final exact-SHA source freeze and reservation approval, every affected installation's signed read-only lineage evidence, Agent5 independent PG18/browser role/finance/stock tests, positively verified salvage and recovery, device/merchant/provider/operator acceptance, and a valid matching automatic DB+private-media backup/restore receipt. These are separate gates, none bypassed by isolated tests.

**Final status:** Delivered source-controlled review controls, **9/9 new source-only tests PASS**, and **new disposable numbered-221 PostgreSQL18 COGS schema/classifier/restricted-app denial plus authenticated warranty/cash PASS**. Installation-wide lineage, the separately observed paid mixed partial-return 409 diagnostic, positive persisted salvage event provenance, independent final QA, A00 numbering/derivative approval and owner signoffs remain **HOLD**. No production SQL, main merge, deployment, flag changes or manual backup were performed by this Agent branch.
