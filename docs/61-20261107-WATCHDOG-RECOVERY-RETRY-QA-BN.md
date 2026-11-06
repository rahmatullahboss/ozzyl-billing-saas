# Ozzyl Billing — Backup/Storage alert recovery retry and date-stable QA

**Date:** 2026-11-07 (Asia/Dhaka). **Base:** `dc7d353` on `main`.
**Scope:** Existing host watchdog state machine and one disposable Credit/Delivery QA fixture only; no new cron job, email service, Docker image, migration, live payment, queue or Worker.

## Reviewed baseline
- The previous host capacity change `fcfe07f` already added read-only `/data` preflight (free space at least 20 GiB **and** 5%), disk email alert, six-hour throttling and a safe existing-cron executable alignment. **Preserve it.** See [host report 60](60-20261106-HOST-CAPACITY-CRON-SAFETY-BN.md).
- The canonical crontab runs daily encrypted R2 backup at 03:25 UTC from the existing production working directory, and backup/storage watchdog every two hours. Recipients and Resend sender/provider are configured in the existing restricted cron/environment. The monitored log has verified backup/restore PASS markers and previous healthy watchdog states.
- An unhandled edge case remained: if a failure warning had been sent and the recovery email attempt failed, the stored status changed to HEALTHY. The next cron run could not retry that recovery alert. This affected both backup and storage signals; it did **not** alter backup integrity or business transactions.

## Narrow implementation
1. `scripts/backup-watchdog.mjs` exports `nextAlertState`, tested with injected fake notification delivery. A failed recovery is persisted as `backupPendingRecovery` or `storagePendingRecovery`, both backward-compatible additions to the existing chmod-600 state file.
2. Retain the existing six-hour alert throttle, provider idempotency, separate backup and storage statuses, safety thresholds and existing recipients. No synthetic email is sent to Resend in tests.
3. `tests/order-delivery-api.test.ts` derives a new invoice's report issue date from its actual PostgreSQL `created_at` in Asia/Dhaka, instead of assuming the test is always run on 6 November. Payment-event dates remain fixed to 6 and 7 November to prove their separation from sale issue dates. This fixes a regression discovered after Bangladesh midnight without changing production finance code.

## Local acceptance evidence
- `npm run test:ops` **11/11 PASS, 0 FAIL** (includes capacity, cron safety and two new recovery delivery tests).
- `npx tsx scripts/verify-retail-qa.ts` **104 total: 100 PASS, 0 FAIL, 4 environment-gated SKIP** with fresh disposable PostgreSQL migration double run and isolated restore.
- `npm run qa:retail:specialized` **8/8 PASS** (private media 4/4, audit 3/3, QA-only tax 1/1); no production data touched.
- `npm run build` PASS (existing front-end large-chunk warning).
- Physical POS58/POS80/A4/A5 print devices, nonempty real media restore, authenticated merchant UAT and four opt-in/gated suites remain unverified.

## Host release constraints
- The existing cron executable is already aligned to `/data/pos/ozzyl-billing-stock-main-final/scripts/backup-watchdog.mjs`; a non-force `main` update replaces the script for the **next** scheduled run. No rewrite of the backup cron, recipient, production secrets, media configuration or Docker containers is needed.
- **Executed:** `873555e` fast-forward merged into local `main`, non-force pushed to private GitHub, and 11/11 operations tests passed again. `npm run storage:preflight` reported **125.21 GiB / 9.09% free, HEALTHY**. The existing cron repair command returned `ALREADY_ALIGNED`; no crontab was rewritten by this release.
- **Executed:** Manual host smoke twice from the established backup-log directory using the current `main` watchdog path. Both returned **backup HEALTHY, storage HEALTHY, alert NO_ALERT_NEEDED**. First run deliberately omitted the recipient; the second used the established cron recipient and reported `notificationConfigured:true`. No alert email was sent in either run and the real backup state file remained in use.
- The next actual scheduled cron invocation and real Resend delivery during a genuine failure remain separately unverified. A healthy smoke is not proof that an email was delivered.
- Do not delete HMS/project assets or production Docker volumes to reclaim storage.
