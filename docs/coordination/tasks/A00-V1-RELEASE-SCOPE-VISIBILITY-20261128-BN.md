# A00 — canonical lineage PASS is not production release GO

Date: 2026-11-28, baseline GitHub main `7c5094da224941bf7028cb6277f42476036cbb98`. This change is a read-only release-reporting hardening. No database/schema/Finance/runtime route, SQL, backup, cron, Android source or production deployment change.

## Defect and fix

The read-only canonical command `npm run release:v1:live-lineage:check` returned `status:LOCAL_CANONICAL_LINEAGE_MATCH` and `blockers:[]`, although the same JSON also had `allInstallationsAttested:false`, `productionSqlAuthorized:false`, and `ownerAndDeviceReleaseAccepted:false`. The local-only `blockers` array is correct for checksum drift, but can be mistaken for full V1 release authorization when read alone.

Added explicitly separate `releaseReady:false`, `productionDeploymentAuthorized:false` and `releaseGateBlockers`. The six currently missing certification categories are: owner all-installations census, per-installation read-only inspection, 144 proposed SQL admission, independent final V1 certification, physical Android merchant hardware, and production release authorization. This deliberately does NOT modify local checksum status or make the command exit 2 when canonical history is intact; `release:v1:admission:check` remains an independent fail-closed command.

## Verified checks

- First ran the new tests, correctly observed 1/5 FAIL (missing `releaseReady`).
- Implemented the narrow source report change. Targeted tests `node --test tests/a00-v1-live-canonical-ledger-readonly.test.mjs` **5/5 PASS**, including genuine checksum drift fail-closed simulations.
- Actual read-only `npm run release:v1:live-lineage:check`: **exit 0**, canonical PG18 `ozzyl_billing` 72 rows exact historical source hash `926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7`. Clearly emits `releaseReady:false` and six blocked release categories. No production data writes.
- Actual admission still **exit 2** with `INSTALLATION_CENSUS_NOT_ATTESTED`, `NOT_ALL_INSTALLATIONS_INSPECTED`.
- Existing paired R2 database/media restore receipt freshness **PASS** from 2026-11-28T12:48:41.352Z, 210 GiB+ free storage **PASS**. Android package config check **PASS**, while ADB device list is empty. Production app observed healthy on older image.
- Reuse reviewed existing full proposed 231 source-owned 20 runner-case evidence (baseline 7ff835ce + newly qualified e797ebb4), without pretending to re-run 20/20 after this reporting-only change. No production deployment or new SQL.

## Production gate

Do not deploy proposed 144 migration files, change merchant flag, replace active Docker app, or claim signed hardware UAT until actual complete installation census/authoritative admission, independent final V1, real Android10 scanner and receipt printers, and controlled live-change evidence are available. The seven overlapping unnumbered candidate SQL sidecars remain deliberately excluded pending semantic adjudication; they must not be blindly appended. Signed release APK is not certified.

This release-reporting change is safe to merge independently without affecting live service. No claim that the blocked full V1 is complete.
