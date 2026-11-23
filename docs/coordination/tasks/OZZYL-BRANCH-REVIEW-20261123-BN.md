# Ozzyl Billing — Git Branch Reconciliation (2026-11-23)

This is a mechanical ref inventory, not 500+ independent code reviews or blanket merge authorization. Full SHA and ancestry in OZZYL-BRANCH-REF-INVENTORY-20261123.json. Regenerate with node scripts/a00-branch-inventory.mjs.

- Main SHA: 98e4d93eff10a1c10f1e5f7c2d0846b79b08e89a
- A00 integration QA-only SHA: 408adfbe94cad445676a8769aaf81d8e71b1bec0
- Remote refs inventoried: 538 (includes main/integration, historical and backups).
- INTEGRATION_QA_HOLD: 1
- IN_INTEGRATION_QA_ONLY: 119
- MAIN: 1
- MAIN_ANCESTOR: 170
- RECENT_UNINTEGRATED_REVIEW_REQUIRED: 6
- HISTORICAL_BACKUP_OR_ARCHIVED: 51
- OLDER_DIVERGENT_REVIEW_REQUIRED: 190

## Recent remote branches not ancestors of A00 integration

| Branch | SHA | Date | Decision |
| --- | --- | --- | --- |
| origin/integration/agent-d-101-reconcile-qa-20261122 | 5e56148a3fd6 | 2026-11-22 | Manual source review needed |
| origin/integration/agent-d-97-reconcile-qa-20261122 | 37ff0becf39c | 2026-11-22 | Manual source review needed |
| origin/integration/agent-d-93-origin-recovery-qa-20261122 | 2b4d9fc802d4 | 2026-11-22 | Manual source review needed |
| origin/integration/agent-d-89-combined-qa-20261122 | 11eb3ad97888 | 2026-11-22 | Manual source review needed |
| origin/task/agent-a-damaged-pack-custody-20261121 | ed7a8d16858a | 2026-11-21 | Manual source review needed |
| origin/task/agent-a-sealed-pack-sales-20261121 | 06c4ba35acff | 2026-11-21 | Manual source review needed |

## Manual functional review
- Main Basic V1 Expense period filters: tests and build PASS, merged into main 98e4d93eff10a1c10f1e5f7c2d0846b79b08e89a.
- A00 #107 combined QA-only: original pharmacy relocation, quarantined supplier return, source-only D origin recovery #106 and E recall trace index #107; all not registered as production SQL.
- Agent F independent 105 verification was PASS in scoped lanes; populated rehearsal blocked by isolated QA database startup, so no independent new #107 certification.
- Agent A pack COGS/transaction witness: integrated A00 #107 and native PASS, ACTIVE G10 internal credit settlement still missing.
- Agent B ACTIVE warranty GET-only preview integrated in A00, postingAllowed false; requires original final settlement writer.
- Agent C original pharmacy bulk hold: merged to A00, native 19/19 and Chromium PASS; depends on unadmitted #107 schema.
- Agent E recall contacts: merged into A00, original-owner trace native/browser PASS, optional index admitted only to QA #107.
- Agent D reverse-origin recovery SQL #106: merged A00 and targeted 11/11 PASS; independent final source/security and production admission not complete.
- Older Android bill history + Google Credential Manager: auth/native/network code, cannot release without Android and security QA.

## Merge gates
Main may receive independently reviewed compatible source-only features and tests. Do not wholesale merge 1088+-path A00 advanced branch while 107 SQL proposals remain NOT_ADMITTED.
A00 can integrate reviewed follow-up agents with scoped tests; original writer/tenant/permission/finance/recovery gates remain.
Production deployment, Android APK and schema admission are separate release decisions, never implied by a Git push.
