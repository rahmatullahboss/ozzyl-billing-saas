# Agent 6 → Agent 3 / A00 — Finance-corrected migration admission handoff

**Date:** 2026-11-26  
**A00 starting baseline:** 005b9e16ab17ae34946c086d095d519479102acb  
**Verified executable task SHA before report:** 6ff3fc3d652e7dde1cbdac508050208ddf902246  
**Branch:** task/agent6-final-admission-finance-successor-20261126  
**Decision:** INTERNAL_QA_PASS / ADMISSION_HOLD. A00 alone integrates, reserves and deploys.

## 1. Root cause and Finance/serial review

The former proposed migration 232 replaced public.g16_apply_original_partial_return with an EXCHANGE_CREDIT-only refund-record selector while allowing ordinary CASH, MANUAL_BANK and MANUAL_MOBILE in its validation. On 221-schema synthetic authenticated PG18 this caused 409 G16_PARTIAL_RETURN_REFUND_INVALID on legitimate paid partial return.

The same late replacement omitted the previously implemented damaged_unit_ids mixed physical partition from original candidate step 191. Fixing the refund selection alone revealed SERIAL_DAMAGED_PACK_CONDITION_INVALID for an intact/damaged mixed box. These are source-level incompatibilities, not reasons to weaken guard policies.

Proposed additive 236 (SQL source: sql/candidates/agent6_g16_manual_partial_refund_select_successor_UNNUMBERED.sql) corrects the ordinary refund select with exact amount, same transaction, one original record, and retains the separately restricted two-record CASH/EXCHANGE_CREDIT warranty split. It restores the previously implemented exact damaged unit partition, keeps authenticated tenant/OWNER/branch/shift/serial/conservation gates, and validates its own predecessor function/schema and no role escalation. It does not add grants or a competing financial writer.

**Agent 3 must independently review** ordinary recorded vs physical CASH refund, method/amount/split requirements and original money history. The serial/G16 owner must independently review damaged-unit source and custody parity. A00 alone may approve final forward admission and integration.

## 2. Proposed immutable 222 schema

- Original 87 recorded SQL filenames and SHA-256 checksums: unchanged.
- Original 110 pinned candidates and 24 original overlays: unchanged, same first 134 forward identities/checksums.
- One additive proposed 135th forward after 235: **236**. No collision or historical rename.
- Distinct 236 source SHA-256: **2f10964ed9094eeb60a2241b8581ebf0479b83609b5602de744a2eeb10fb3763**.
- New manifest: docs/coordination/tasks/AGENT6-FINANCE-CORRECTED-FORWARD-MANIFEST-20261126.json.
- New verifier/stager: scripts/agent6-finance-successor-222-package.mjs, reusing existing 221 verifier and original src/migrate.ts. No active sql/ or src/migration-manifest.ts edit.
- Production authorization and A00 number reservation both remain false.

## 3. Actual executed disposable PostgreSQL18 evidence

Command: AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs business222

**Exit 0:** real canonical 72 baseline → 150 applied, 72 skipped → 222 total ledger; replay 0 applied / 222 skipped. Exact staged checksum ledger held across original authenticated tests.

Markers:
- AGENT6_NUMBERED_222_COGS_SALVAGE_SCHEMA_AND_CLASSIFIER_PASS
- AGENT6_NUMBERED_222_COGS_RESTRICTED_APP_AND_MIGRATION_DENIAL_PASS
- A00_NUMBERED_222_AUTHENTICATED_CASH_AND_ZERO_BACKED_PASS
- A00_NUMBERED_222_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS
- **AGENT6_222_POSITIVE_PERSISTED_SALVAGE_PG18_PASS**
- AGENT6_CANONICAL_DISPOSABLE_DESTROYED

The positive original workflow used the existing authenticated sealed-sale/return fixture in a dedicated physical stock setup: paid mixed partial return; actual intact/damaged original serial source; HOLD → SALVAGE_INSPECT → physical pack opening → salvage restore; immutable stock-movement/COGS readback, recovered cost 100 and physical +1 without second financial refund. The runner generates a temporary ledger-222 fixture copy and removes it, leaving original tests unchanged. It preserves negative wrong-pack, invalid-unit and duplicate/replay assertions. Earlier 409 failures were resolved without altering the historical SQL.

Command: AGENT6_MIGRATOR_DISPOSABLE_QA=YES node scripts/agent6-final-migrator-pg18-qa.mjs rollback222

**Exit 0:** original 87 present, forced last-step SQL exception, all new migrations rolled back, original 87 retained. Corrected retry 135 applied / 87 skipped to 222; replay 0 / 222. AGENT6_222_FINAL_236_ATOMIC_ROLLBACK_PASS. Disposable container destroyed.

Source-only: both the pinned 221 package verifier and new 222 source verifier passed. 13/13 targeted manifest/lineage tests passed. These results are isolated engineering QA, not an installed-production or hardware certificate.

## 4. Actual installation inventory and owner prerequisites

The roster in docs/coordination/tasks/AGENT6-FINANCE-222-INSTALLATION-ROSTER-20261126.json identifies only the known canonical Billing Compose instance, from the 2026-11-25 14:31:51 UTC **aggregate read-only** observation: 72 recorded / 87 registered, 15 absent, no observed mismatch/collision. It does not contain raw filename/checksum rows. Other historical POSNEXT/Dealer/Electronics, offline and remote installation inventories are unknown, NOT assumed empty.

The roster deliberately sets inventoryDeclaredComplete=false with missing owner-supplied raw snapshots. Actual offline reconciliation returns exit 2, INSTALLATION_CENSUS_NOT_ATTESTED and READ_ONLY_SNAPSHOT_UNAVAILABLE, admission A00_REVIEW_HOLD_NO_PRODUCTION_SQL. No live SQL was executed in this task.

Required external decisions: complete owner-attested installation census; authorized fresh read-only raw installed ledgers for each; explicit collision-safe lineage plan for any alternative 087–092 historical identity; Agent3 and G16/serial independent semantic review; independent Agent5 final frozen-SHA tenant/RLS/finance/stock acceptance; A00 102–236 namespace review/reservation; cutover owner approval, existing paired encrypted DB+private-media backup/restore validation and merchant/device/operator scope.

## 5. Rollback and integration contract

Before commit: single canonical PG advisory-locked transaction must roll back DDL and ledger together; never modify original history. After commit: no destructive down migration, financial/serial/stock deletion or blind historical ledger reset; only A00-approved forward correction or consistent paired DB+private-media restore with post-snapshot write handling. Do not run an incompatible app binary against newer schema.

**Final review decision:** technical isolated 222 proof PASS; final production admission remains HOLD pending independent signoffs, actual installation roster and A00 authority. No Main merge, live SQL, deployment, automatic backup trigger or feature activation performed.
