# Billing SaaS — Shared /data capacity preflight and disk alert policy

**Date:** 2026-11-06 (Asia/Dhaka). **Project:** `ozzyl-billing-saas`. This is an **operations-only** change: no schema migration, API, financial data, production container build, new queue/ledger, or cleanup operation.

## Incident and scope

During Finance+Category QA, the shared host `/data` filesystem briefly reached 100% and a disposable PostgreSQL test returned `53100 No space left on device`. This is NOT evidence that the live Billing PostgreSQL was corrupted. Space changes concurrently because this host hosts multiple unrelated projects. Do not automatically run `docker system prune`, `docker volume prune`, delete any `/data` project files or alter live PostgreSQL volumes. After earlier host recovery, preflight showed about 127 GiB available out of 1376.95 GiB.

## New host-only controls

- `npm run storage:preflight` reads Linux `statfs('/data')` and prints status, free GiB and percent. It fails with exit code **2** if free space is below **20 GiB OR 5%** of the volume. Both limits must pass, and an unreadable filesystem **fails closed**. No data is written or deleted by this command.
- `scripts/backup-watchdog.mjs` also reads `statfs('/data')` and independently reports `storage.status`. Existing backup freshness check is unchanged and independent. If space is low/unreadable, watchdog exits **2** and can send a separate alert; if backup is stale it still alerts as before. Disk alerts have their **own state/recovery/6-hour suppression field** so one alert cannot silence the other.
- Email is conditional: pre-existing `BILLING_ALERT_TO`, `RESEND_FROM` and `RESEND_API_KEY` must be valid. No new recipient, credentials, mail service or background agent is created.
- Disk monitoring NEVER blocks taking an encrypted backup, creates a database, changes capacity, or cleans files. The **release preflight** must be checked separately before image builds and migrations, and stopped/rechecked if the shared volume falls below policy mid-release.
- Unit tests cover exact threshold boundaries, small+large volumes, inconsistent statfs, and original verified backup marker behavior.

## Cron drift finding and intended correction

Before this patch, host crontab used `/data/pos/ozzyl-billing-discount-live-20261106` (code at `0a1361f`) for its 03:25 UTC daily offsite backup and two-hourly backup watchdog. Its existing backup/monitor script SHA-256 **matched** the newer operational copy at inspection and the verified R2 backup log was healthy. Nevertheless, an older checkout hard-coded in cron could fail to pick up future bugfixes. To avoid editing other projects, preserve the already working backup schedule and log paths. Update **only** the Billing watchdog cron executable to the current reviewed `main` script by absolute path while keeping the same working directory, `.env.production`, recipient, state file and log, and verifying all unrelated crontab lines byte-for-byte. The existing backup runner path remains an explicit follow-up until its stable canonical runner is certified.

## Executed acceptance on this host

- Source merged and pushed directly to `main` at **`fcfe07f`**; no new application Docker image or database migration was required.
- `npm run test:ops`: **9 PASS, 0 FAIL, 0 SKIP** (backup freshness, media restore markers, cron isolation/idempotence, statfs thresholds and corrupt-input rejection).
- `npm run storage:preflight`: **HEALTHY**, about 127.13 GiB / 9.23% free from 1376.95 GiB shared `/data`.
- `node scripts/align-billing-watchdog-cron.mjs --apply`: `APPLIED`, with existing daily backup schedule and all unrelated crontab lines preserved. Follow-up read-only dry-run: `ALREADY_ALIGNED`.
- Controlled immediate host smoke from the existing Billing cron working directory, using absolute `main/scripts/backup-watchdog.mjs`: **backup HEALTHY**, **storage HEALTHY**, both alerts `NO_ALERT_NEEDED`. Recipient was deliberately disabled **for this smoke test only**; the scheduled cron still has its existing configured alert recipient.
- The original daily backup runner remains pinned to the previous checkout because it has independent working backups and matching reviewed script checksum. Do not silently replace or reschedule it; first certify a stable canonical runner with the same encryption, media and log behavior.
- **Unverified:** actual future two-hourly cron invocation using the new absolute executable, provider email delivery/recovery, and future 03:25 UTC unattended daily backup after this change.

## Operational acceptance boundaries

- Running `npm run test:ops` exercises backup and storage pure functions; `npm run storage:preflight` tests real host storage read-only.
- A successful initial watchdog run **is not proof** that a future low-disk email will arrive; alert provider authorization/delivery and daily unattended backup must be checked independently.
- The production source and build status must be tracked separately from ops-script source. Do not redeploy the runtime app merely to change this host-side watchdog.
- Do not modify historical R2 objects or backup encryption keys. Keep at least two verified restore points and preserve the last known-good Docker image.

## Next open work

1. Verify a real two-hourly scheduled run after cron change, with `storage.status` and backup freshness in the log. Monitor `/data` occupancy and investigate **per-project** allocation read-only.
2. Prove notification delivery and recovery semantics with a non-financial test that does not falsify a production backup or fill the production disk.
3. Nonempty real product-media restore, PITR/RTO, physical printers and authenticated merchant UAT remain outside this ops patch.

**Later update (2026-11-07):** This report describes the historical state when daily cron still used the old checkout. The subsequent [release 63](63-20261107-BACKUP-CRON-ALERT-DELIVERY-BN.md) aligns the daily runner to the verified production checkout, confirms two real scheduled watchdog runs, and records a Test Only email with provider-reported `delivered` status. Next unattended daily backup from the new path remains to be observed.
