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
- The **business72** mode of **scripts/agent6-final-migrator-pg18-qa.mjs** now runs a read-only source COGS/nonstock salvage SQL query against the full 221 numbered schema and invokes the existing provenance classifier tests. This is schema/predicate proof only, **not** an invented positive physical salvage transaction or independent restricted-role certification.

## Newly executed QA (isolated source-only checkout)

| Check | Actual result |
| --- | --- |
| node --test tests/agent6-reconcile-installations.test.mjs | 6/6 PASS |
| node --test tests/agent6-forward-manifest-contract.test.mjs | 3/3 PASS |
| node --check scripts/agent6-reconcile-installations-offline.mjs | PASS |
| node --check scripts/agent6-export-lineage-readonly.mjs | PASS |
| node --check scripts/agent6-final-migrator-pg18-qa.mjs | PASS |

The two test suites used a disposable copy in a separate QA directory. The forward-manifest contract suite used the exact committed 111,917-byte manifest. The **new** COGS numbered-schema PostgreSQL 18 test has **not been executed**; do not claim its marker as PASS.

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

**Final status:** Delivered source-controlled review controls and **9/9 new source-only tests PASS**. Installation-wide admission, new 221-schema COGS PG18 execution, independent final QA and owner approvals remain **HOLD**. No production SQL, main merge, deployment, flag changes or manual backup were performed by this Agent branch.
