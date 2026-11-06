# Ozzyl Billing — Daily R2 backup cron alignment and alert delivery evidence

**Date:** 2026-11-07 (Asia/Dhaka). **Project:** Fastify/PostgreSQL Billing SaaS. **Scope:** Host-scheduled encrypted backup script path and explicit one-off monitoring email. No billing/runtime migration, invoice write, new cron job, R2 deletion or Docker cleanup.

## Why this matters

At audit start, the existing daily 03:25 UTC encrypted R2 backup cron executed from `/data/pos/ozzyl-billing-discount-live-20261106`, an older checkout on `0a1361f`. The two-hourly backup/storage watchdog had already been safely aligned to the current `main` script, and actual scheduled watcher log entries showed **backup HEALTHY** and **storage HEALTHY**. The previous unattended daily backup on 2026-11-06T03:25Z also had a verified `OFFSITE BACKUP PASS` marker.

The old and current live deployment checkouts had **identical SHA-256 content** for `backup-offsite.mjs`, `pilot-backup.mjs`, `pilot-restore-check.mjs`, and `backup-media-offsite.mjs`. Their `.env.production` and `logs` symlinks resolve to the **same restricted production targets**. However, each checkout has its own private `backups/production` directory. Aligning the scheduled backup to `/data/pos/ozzyl-billing-live-20261106` matches the path already used by recent verified production release backups; previous old-checkout backup archives remain untouched.

## Exact dry-run and acceptance tests

- New `scripts/align-billing-backup-cron.mjs` changes **only** the existing 03:25 UTC daily Billing backup line's working directory. It rejects unexpected/duplicate Billing jobs, checks the watchdog line, checks shared env+log targets and compares all four helper script hashes before `--apply`. Every other crontab line, backup time, log redirection, alert recipient and watchdog command is preserved.
- Existing `scripts/align-billing-watchdog-cron.mjs` accepts either the old or new known-safe daily runner location, so future watcher alignment checks remain idempotent.
- `npm run test:ops`: **16 PASS, 0 FAIL, 0 SKIP**, including cron before/after acceptance, incidents/recovery, disk thresholds, old-state compatibility and safe test email payload validation.
- `node scripts/align-billing-backup-cron.mjs` initial dry-run: `DRY_RUN_CHANGE_READY`; `node scripts/align-billing-watchdog-cron.mjs` returned `ALREADY_ALIGNED`.

## New-runner production backup rehearsal (completed before cron change)

From `/data/pos/ozzyl-billing-live-20261106`, using the existing protected production environment:

- **2026-11-06T23:39:01.900Z** encrypted R2 backup `ozzyl-billing-2026-11-06T23-39-01.900Z-7fd3f3e1.pgc.gcm`, 190,106 encrypted bytes: R2 checksum MATCH, isolated PostgreSQL RESTORE PASS, private-media RESTORE PASS (**0 objects / 0 active metadata references**).
- Independent restored-production-copy migration twice PASS; **17 financial fingerprints unchanged**, **20 FORCE-RLS**, app least privilege, two-tenant isolation and expense accounting PASS; **10 original invoices**. The preflight did not mutate live PostgreSQL. Encrypted archive SHA-256: `148c94e18bed48780a8b68bb3b4983273c88364f866748d2d9a0f398da13948b`.

## Monitoring email acceptance

- An opt-in `scripts/alert-channel-smoke.mjs --send` sent **one** clearly labeled `[Test Only]` monitoring email to the **already configured** Billing alert recipient via the existing production Resend sender. It did **not** spoof a disk/backup incident, edit the watchdog state, create a financial transaction or modify cron.
- Provider returned an accepted message ID; a follow-up read of that exact message returned `last_event: delivered` at the provider (test accepted at 2026-11-06 23:41 UTC). This proves **provider-reported delivery**, not recipient inbox reading or a real forced-failure alert end-to-end. The state machine's failure and recovery paths remain covered by isolated deterministic tests.
- The test command requires explicit `--send` and canonical production environment; a daily idempotency key avoids duplicate test emails when retried in the same UTC day.

## Go-live and open limitations

- Host installation and independent post-change cron reinspection are recorded below. A dry-run and backup rehearsal still do not prove that the **next** unattended 03:25 UTC run has occurred.
- Keep the previous production backup archives and app rollback image. Do not prune Docker/volumes, delete unrelated data, or weaken Cloudflare security for a synthetic test.
- Media object recovery is still unproven against nonempty real production data; actual 58/80mm printer, A5, and authenticated merchant UAT remain open.

## Final executed activation

- **Source:** `1d8545d` fast-forward merged into `main` and pushed to `origin/main`. Rebasing onto the concurrent `70646b0` incident-scoped Resend notification improvement and newer `0f175b8` QA documentation did not overwrite those changes.
- **Host:** `node scripts/align-billing-backup-cron.mjs --apply` reported `APPLIED`; the only changed cron line is the 03:25 UTC daily backup working directory, now `/data/pos/ozzyl-billing-live-20261106`. Read-only `crontab -l` confirmed the existing watchdog, HMS and other scheduled jobs unchanged. Both `align-billing-backup-cron.mjs` and `align-billing-watchdog-cron.mjs` then returned `ALREADY_ALIGNED`.
- **QA on latest reviewed `main`:** `npm run test:ops` **18 PASS, 0 FAIL, 0 SKIP**, including the unrelated concurrent incident-identity tests. Billing Docker application remains Healthy; shared `/data` had about **124 GiB** free (91% used) at post-change check.
- **Alert:** The single Test Only email was accepted by Resend with ID `01a1b33d-344f-73ba-8ae2-0287ffa08fd1`. Direct provider lookup returned HTTP 200 and `last_event: delivered` for that same ID. This is **provider-level delivery**, not proof the recipient read it or that an actual forced outage was exercised.
- **Next scheduled daily backup:** 2026-11-07 **03:25 UTC / 09:25 Bangladesh**. That unattended run from the newly aligned path has **not occurred at report time**; its later R2/download/restore marker must be inspected before declaring the cron change autonomously certified. The already completed manual R2 backup from that exact production checkout is verified above.

No application image, live database schema, invoice/payment, Cloudflare configuration, alert recipient, backup bucket, R2 object, or another project's files were modified by the cron activation.
