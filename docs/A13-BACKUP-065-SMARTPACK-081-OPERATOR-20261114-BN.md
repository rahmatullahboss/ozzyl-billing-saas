# Ozzyl Billing — A13 backup source repair, verified R2 backup and safe cron cutover

**Date:** 2026-11-14 · **Scope:** backup/recovery only, no Smart Pack activation, no app deploy, no production schema change.

## Evidence confirmed from real host, read-only

- App and PostgreSQL are healthy. App source checkout changed to the isolated Barcode 080 production candidate; database remains **62** immutable rows: 001–065 followed by independently installed 080.
- Existing daily 03:25 UTC backup cron still runs `/data/pos/ozzyl-billing-release-auth064-20261112` at source `e795f90...`. Its restore bootstrap lacks `ozzyl_coupon_writer`, required for ACL-inclusive restore of Coupon 065. That scheduled source also lacks the newer paired V2 DB + private-media receipt.
- Latest successfully reported joined encrypted DB+media restore: **2026-11-13T03:25:01.465Z**; the 14 November marker is absent. This is **HOLD**, even though a DB ciphertext upload occurred during the failed run.
- **Connector environment has `CI=true`.** Do **not** unset CI, forge receipts, run real R2 backup/recovery through CI or use production secrets to defeat this guard. The work in this review branch is source-only.

## Reuse of the existing system, no second backup engine

- `scripts/a13-fresh-paired-backup-operator.mjs` is a narrowly guarded wrapper around existing `scripts/backup-offsite.mjs`. The existing engine performs AES-256-GCM DB backup, private R2 PUT/GET, checksum, actual isolated PostgreSQL18 restore with ACLs, private-WebP restore, and DB/media reference parity.
- The wrapper pins clean source SHA, live app/DB health, immutable 62-row production ledger, secret-file permissions, source media directory and private log, rejects CI/GitHub Actions, and ensures live image/schema did not change during the run. Only after **both** canonical success receipts pass does it append to the **existing private backup log**: one `OFFSITE BACKUP PASS`, one `G11_PAIRED_R2_BACKUP_V2`, and one exact `A13_PAIRED_BACKUP_SOURCE_VERIFIED <sha> <filename>`. Failed/partial backups are never marked PASS; no production migration, app restart, scheduler edit or R2 deletion occurs.
- `scripts/a13-backup-cron-cutover-operator.mjs` requires the last joined success from that same SHA before moving the **single** 03:25 backup job to a new release checkout. It verifies the old and new checkout's resolved .env, logs and backup archive directories are **identical**, pins watchdog command, preserves every unrelated cron line, and compare-and-swaps the full crontab on `--apply` only. The target name must be `/data/pos/ozzyl-billing-backup-065-YYYYMMDD-<sha7>`, checked against a clean exact SHA checkout.
- Source-only unit tests: 7/7 PASS for paired receipt, stale/malformed proofs, cron target, watchdog and unrelated job preservation. Local read-only policy dry run against actual crontab PASS.

## Authorized genuine non-CI operator sequence (NOT executed by this ChatGPT CI connector)

Perform only with legitimate infrastructure operator access and approved exact reviewed SHA from PR #32. Prepare a clean Git worktree at `/data/pos/ozzyl-billing-backup-065-20261114-<sha7>` pointing at the reviewed commit. This directory must not contain an app production deploy, and **must not be made the live app checkout**.

In the new backup-only checkout, create only the existing canonical file/directory pointers, with no content copying:

- `.env.production` must point to the same real file as the scheduled Auth064 checkout's `.env.production` (actual file mode `0600`).
- `logs` must point to the same real directory as the scheduled checkout's `logs` (mode `0700`).
- `backups/production` must point to the same real directory as the scheduled checkout's `backups/production` (mode `0700`); do not redirect archive retention accidentally.
- Confirm `git status --porcelain` empty and `git rev-parse HEAD` equal to the reviewed full SHA; preserve the existing backup helpers and `pg_restore --exit-on-error` ACL check.

Then perform the guarded sequence, from that new checkout (substitute the exact SHA and checkout path, never a guessed identifier):

```sh
node scripts/a13-fresh-paired-backup-operator.mjs --check

OZZYL_PAIRED_BACKUP_OPERATOR=APPROVED_ONE_TIME \
OZZYL_BACKUP_EXPECTED_SHA=<reviewed-full-sha> \
node --env-file=/data/pos/ozzyl-billing-production/.env.production \
  scripts/a13-fresh-paired-backup-operator.mjs --execute

OZZYL_BACKUP_NEW_RELEASE_ROOT=<approved-backup-only-checkout-path> \
OZZYL_BACKUP_APPROVED_SHA=<reviewed-full-sha> \
node scripts/a13-backup-cron-cutover-operator.mjs --check

OZZYL_BACKUP_NEW_RELEASE_ROOT=<approved-backup-only-checkout-path> \
OZZYL_BACKUP_APPROVED_SHA=<reviewed-full-sha> \
OZZYL_BACKUP_CRON_OPERATOR=APPROVED_SWITCH \
node scripts/a13-backup-cron-cutover-operator.mjs --apply

A13_BACKUP_EXECUTOR_READONLY=YES node scripts/a13-backup-executor-readonly.mjs
node scripts/a00-audit-backup-freshness-readonly.mjs
```

**Stop on any nonzero exit.** Before switching cron, validate actual current production app health and the 62-entry ledger, clean checkout, completed fresh DB+WebP R2 restore marker and exact source SHA. Never bypass `CI`, never modify historical ledger rows or weaken restore ACL/crypto checks. The backup-only cron switch is independent from a Smart Pack 081 release.

## Remaining separate gates before Smart Pack 081 production GO

A fresh successfully logged backup is necessary but not sufficient. A00 must independently authenticate/decrypt **the actual paired R2 DB/private-media archives** on a restored production copy and compare effective ACLs, finance, tenant RLS, stock and WebP bytes. Rehearse the exact **62→67** canonical migration on that restored copy with checksum denial and full replay, verify rollback strategy, test a physical printer and phone scanner, and approve release. Until then **Draft PR #32, feature flags OFF, no live migration or app deployment**.
