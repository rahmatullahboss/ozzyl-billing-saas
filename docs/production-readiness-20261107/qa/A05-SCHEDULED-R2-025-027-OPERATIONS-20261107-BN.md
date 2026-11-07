# Agent 05 — Scheduled R2 Backup, 025–027 Restored Production Copy, UAT and Hardware
**Date:** 2026-11-07 (Asia/Dhaka) · **Inspection:** 03:59–04:11 UTC · **Verdict:** Recovery rehearsal PASS on Agent 01 partial-return SHA; **full production GO remains BLOCKED**.

## 1. Isolation / source identity
- This is **Agent 05's own detached isolated worktree** `/data/pos/ozzyl-billing-golive-a05-20261107`. Starting source commit `ebcc45dbfba4892986f41482e9d85f34f980469f` is Agent 01's partial-return candidate, **not** final Agent 00-integrated release.
- Agent 05-owned script: `scripts/a05-verify-production-copy-025027.mjs`. It is derived from the existing audited production-copy preflight but adds a 30-table critical inventory, 24 tenant FORCE-RLS assertions, all-baseline-row fingerprints, explicit migration ledger replay, append-only grants, FK checks and synthetic two-tenant visibility checks. It creates and removes only its random loopback-local disposable PostgreSQL 18 container. **No live production migration.**
- Execution used the existing dependency installation from Agent 01 through a temporary local `node_modules` symlink; the symlink was removed after QA. For reproduction, install dependencies in this isolated A05 worktree (`npm ci`) or execute this verifier in an approved clean candidate environment. No external dependencies are committed.
- Git origin/main, A00 worktrees and other agents may progress independently. A00 must rerun this script **from exact final merged SHA containing 025–027**, or have A05 port the verifier without altering production.

## 2. Scheduled 7 November backup: independently verified, not manual
- Prior scheduled cron: `25 3 * * *`, Bangladesh 09:25. Inspect restricted file `/data/pos/ozzyl-billing-live-20261106/logs/offsite-backup.log`.
- **Log exact successful row:** `OFFSITE BACKUP PASS ozzyl-billing-2026-11-07T03-25-01.323Z-5f777b09.pgc.gcm bytes 190993 R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects 0 active metadata references 0`.
- Archive `ozzyl-billing-2026-11-07T03-25-01.323Z-5f777b09.pgc.gcm`; encrypted size **190,993 bytes**; SHA-256 **`61680113f137f9c0c8b509f7029d46584f06c2ff0cefc0edd71682401b663259`**.
- Independent read-only re-download and hash:
```sh
cd /data/pos/ozzyl-billing-golive-rc-20261107
BILLING_BACKUP_DIR=../ozzyl-billing-live-20261106/backups/production node --env-file=../ozzyl-billing-live-20261106/.env.production scripts/verify-db-offsite-checksum.mjs ../ozzyl-billing-live-20261106/backups/production/ozzyl-billing-2026-11-07T03-25-01.323Z-5f777b09.pgc.gcm
```
**EXIT 0 / PASS**, `r2EncryptedBackupChecksum:MATCH`, `productionDatabaseMutated:false`.
- Media included: encrypted R2 roundtrip/isolated restore PASS by the unattended backup runner, but **0 production objects / 0 metadata references**. This is **not** nonempty real-image recovery certification. The earlier nonempty synthetic-image R2 drill remains a distinct QA category.

## 3. Exact production-copy migration rehearsal, 025 + 026 + 027
**Baseline** from the scheduled encrypted archive: live `schema_migrations` **20**, public tables **34**, forced tenant-RLS **20**, existing invoices **11**.
First pass with Agent 01 source and its existing baseline script:
```sh
cd /data/pos/ozzyl-billing-golive-a01-partial-20261107
BILLING_BACKUP_DIR=../ozzyl-billing-live-20261106/backups/production node --env-file=../ozzyl-billing-live-20261106/.env.production scripts/verify-production-copy-preflight.mjs ../ozzyl-billing-live-20261106/backups/production/ozzyl-billing-2026-11-07T03-25-01.323Z-5f777b09.pgc.gcm
```
**EXIT 0/PASS:** 17 financial baseline metrics unchanged; 20 pre-025 tables verified, 7 financial integrity rules all-zero, app least privilege and two-tenant test PASS. This existing script alone did **not** assert the 027 inventory.

**Enhanced independent run** on the separate Agent 05 source snapshot:
```sh
cd /data/pos/ozzyl-billing-golive-a05-20261107
node --check scripts/a05-verify-production-copy-025027.mjs
BILLING_BACKUP_DIR=../ozzyl-billing-live-20261106/backups/production node --env-file=../ozzyl-billing-live-20261106/.env.production scripts/a05-verify-production-copy-025027.mjs ../ozzyl-billing-live-20261106/backups/production/ozzyl-billing-2026-11-07T03-25-01.323Z-5f777b09.pgc.gcm
```
Both **EXIT 0/PASS**. Exact results:
| Gate | Result |
|---|---|
| Migration run #1 | **3 applied / 20 skipped / ledger 23** |
| Migration run #2 (idempotency) | **0 applied / 23 skipped / ledger 23** |
| Legacy migration checksums | **20 unchanged** |
| Full public schema | **34 → 38** tables |
| Critical snapshot/backup inventory | **30 / 30** tables; previous subset had 28 |
| Tenant FORCE RLS | **24 / 24**; previous subset had 22 |
| 025 return tables | **2/2** present; RLS, FK, append-only grants pass |
| 027 partial-return tables | **2/2** present; RLS, FK, append-only grants pass |
| Existing baseline table row fingerprints | **33 / 33 unchanged** (ledger checked separately) |
| Financial baseline metrics / integrity checks | **17 unchanged / 7 clean** |
| Non-privileged app role, unscoped denial and synthetic two-tenant return-row invisibility | **PASS** |
| Historical invoices | **11 retained** |
| Production database writes | **0**; only disposable container seeded |
| Temporary restoration containers | **removed**; no leftover `ozzyl-prodcopy-preflight` or `ozzyl-a05` QA containers |

**Migration SQL hashes (source SHA `ebcc45d`):**
- 025: `f40994c67604d9f1296281887492999e4f824c985ac445cab722edd89b99844d`
- 026: `8b20924296faafc7bf9ccb17b21d723c7b149d2d3317eca644a0c5d4c1472d36`
- 027: `064050ca7a8ab91f63d581dda806e40f274afc82a3737eb5219f404717a7562c`

This verifies a **restored production snapshot upgraded in isolation**. It does NOT certify the final A00 merged source or application/browser behavior, full-media restoration with real objects, or future compatibility of an old app rollback after new partial-return financial events.

## 4. Production health / disk / watchdog / notification
- At 04:07 UTC: `node scripts/storage-preflight.mjs` produced **HEALTHY**, free **87.12 GiB / 1376.95 GiB (6.32%)**, policy requires **at least 20 GiB and 5%**. No disk cleaning or Docker pruning. Headroom above percentage floor is shrinking; A00/ops should monitor other shared projects without deleting their data.
- `docker inspect --format '{{.Image}} {{.State.Health.Status}}' ozzyl-billing-app-1`: image `sha256:6561979c241f9769e4203aa3f1ed648ce0a03037fb835e0a4663c6ab1e33cc1c`, **healthy**. PostgreSQL container previously healthy.
- The **04:10:01.293 UTC** unattended post-backup watchdog run is now **VERIFIED**: log row references the **03:25:01.323 UTC** scheduled archive, `status:HEALTHY`, `ageHours:0.7`, `alert:NO_ALERT_NEEDED`, `notificationConfigured:true`, `storage:HEALTHY`, `freeGiB:85.53`, `freePercent:6.21`, `storageAlert:NO_ALERT_NEEDED`. Persisted state has `lastSuccess:2026-11-07T03:25:01.323Z`, `backupPendingFailure:false`, `backupPendingRecovery:false`, `storagePendingFailure:false`, `storagePendingRecovery:false`, `checkedAt:2026-11-07T04:10:01.293Z`. This is **real scheduled monitoring**, not an injected failure and not evidence of email dispatch.
- The previously documented Resend **Test Only** message was provider-reported delivered. No actual production incident/recovery alert or recipient inbox acknowledgement was performed today; notification incident E2E remains **NOT CERTIFIED**.
- Scheduled 03:25 job itself IS verified by timestamped successful runner log and independent remote R2 DB checksum. Do not conflate this with manually run backups.

## 5. Rollback readiness (read-only)
```sh
docker image inspect --format '{{.Id}}' ozzyl-billing:rollback-pre-f174891-20261107
docker image inspect --format '{{.Id}}' ozzyl-billing:release-f174891-20261107
```
Previous rollback image **present** `sha256:8565555a6acaf310550fcc20386c1bb4076ef3afa8a71027d4b17a6e98d16c9a`; currently serving image **present/healthy** `sha256:6561979c241f9769e4203aa3f1ed648ce0a03037fb835e0a4663c6ab1e33cc1c`. **No rollback executed** because it would disturb production. Rollback after 027 and real partial-return postings is NOT yet proven safe with older app code. A00 should assess compatibility/forward-recovery and a write-freeze strategy, never run destructive down-migrations against financial history.

## 6. Explicit isolated test shop, Owner/Cashier and physical hardware
- Searched A00 readiness documents: **no explicit approval record, designated test-shop ID, authorized Owner/Cashier account handoff or signed UAT evidence found**.
- Safe aggregated *read-only* live metadata query:
```sql
BEGIN READ ONLY;
SELECT 'candidate_test_labeled_shops='||count(*)||
       ',both_role_memberships='||count(*) FILTER(WHERE owners>0 AND cashiers>0)
FROM (
  SELECT s.id,
    count(m.user_id) FILTER(WHERE m.role='OWNER') AS owners,
    count(m.user_id) FILTER(WHERE m.role='CASHIER') AS cashiers
  FROM shops s LEFT JOIN memberships m ON m.shop_id=s.id
  WHERE s.slug ~* '(qa|uat|test|demo)'
  GROUP BY s.id
) x;
COMMIT;
```
Output: **0 candidate test-labeled shops / 0 candidate shops with both roles**. This is a name-based heuristic only, not proof that no separately named authorized test shop could exist. In any case **authenticated/mutating live UAT remains BLOCKED** absent explicit owner authorization/credentials; no login or transaction attempted.
- `lsusb` on server showed only Intel/Linux hub and Dell iDRAC virtual devices; no labeled POS58/POS80/scanner. `lpstat -p` and `bluetoothctl devices` returned **command not found**. Merchant-terminal USB/Bluetooth devices may exist remotely. Physical **58/80 mm Bengali, cutter, USB/Bluetooth, barcode scan and A4/A5**: **BLOCKED, not PASS**; no operator photos, real printouts or signatures.
- Existing user/operator action checklist: `qa/A05-LIVE-UAT-HARDWARE-CHECKLIST-BN.md`. Physical evidence must use a real approved device, and screenshots/photos must redact PII. Mobile browser preview is not hardware certification.

## 7. Gating verdict / handoff to Agent 00
- **PASS:** 7-Nov scheduled backup execution; independent R2 encrypted DB SHA; PG+empty-media isolated restore; **04:10 UTC post-backup unattended watchdog**; migration 025–027 apply+replay in disposable restored production copy; 30 critical table inventory, 38 total public tables, 24 FORCE RLS; 33 historical row fingerprints; 17 finance metrics; 7 finance integrity checks; synthetic return-table RLS; app-role grants/foreign keys; live app health; rollback image existence.
- **BLOCKED:** explicitly approved isolated test-shop Owner/Cashier UAT; physical printer/scanner/Bengali print/cutter/A4/A5 acceptance; real nonempty product-media recovery; actual incident alert delivery; real rollback rehearsal and migration-027 backward app compatibility; exact final integrated source/Chrome and independent A03/A04/A06/A07 signoffs.
- **P1 watch:** post-cron watchdog disk **6.21% free** vs 5% floor, down from 6.32% during earlier inspection. The 04:10 UTC watchdog is verified HEALTHY/NO_ALERT_NEEDED. Monitor falling shared disk capacity; DO NOT clean other projects, delete backups or run synthetic incidents on shared host.
- **NO FULL PRODUCTION GO** on Agent 05 evidence alone. A00 exclusively decides merge/push/deploy and any live migration. Agent05 made **no production schema or merchant financial write**. The separate disposable QA DB was destroyed.

**A05 changed files (in isolated unmerged worktree):** `scripts/a05-verify-production-copy-025027.mjs` and this report only. No executable runtime/API/schema file changed. No merge/push/deploy.
