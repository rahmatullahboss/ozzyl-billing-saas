# Ozzyl Billing — Follow-up Backup/Storage Alert Incident Retry

**Date:** 2026-11-07 (Asia/Dhaka)
**Scope:** Host backup+storage watchdog notification state only; no Docker code, SQL, storage cleanup, new job or recipient change.

## Reproduced edge case

The canonical `nextAlertState` already persisted `pendingRecovery` after a failed recovery email, but a new LOW/STALE incident occurring within six hours of an older successful failure alert could be incorrectly suppressed. If the new incident's first notification attempt also failed, repeated scheduled runs still saw the old `lastNotifiedAt` and skipped retry.

## Change

- Preserve existing six-hour reminders and recovered-email retry semantics.
- Add per-signal `backupPendingFailure` and `storagePendingFailure` to the existing mode-600 state JSON; default `false` preserves older state files.
- A new unhealthy transition begins a fresh pending failure; an unsuccessful email leaves this pending. It is retried until a send succeeds even if the previous incident's six-hour timestamp has not elapsed.
- Healthy transitions clear pending failure, retain pending recovery until recovery email succeeds.
- Existing cron (03:25 UTC backup; two-hourly watcher), threshold (20 GiB AND 5% free), provider recipient, R2 source, Docker containers and other-project scheduled tasks remain unchanged.

## Verified test and review evidence

- `npm run test:ops`: **12 PASS, 0 FAIL** including new replay test `failed recovery followed by a new outage retries even after the first new alert fails`.
- Independent focused read-only code review of exact diff: **NO P0/P1**.
- No external test email was sent and no production financial data changed.

## Remaining operational limits

- Cron's working directory, log and state are on shared `/data`. A completely full or missing mount may prevent cron log redirection or state persistence. Moving only the Billing watcher state/log to a separate root filesystem requires a separately reviewed change to the cron command and state location; **not completed here**.
- Resend's idempotency key is still based on status/window, not a persisted per-incident event ID. In a fast failure→recovery→failure sequence the provider may deduplicate or reject a changed payload. A fully incident-scoped key needs a separately staged state-machine revision.
- The next real scheduled cron invocation and real email deliverability during an outage remain unverified; do not equate code tests or a healthy manual smoke with a delivered warning.

**Classification:** Narrow source safety improvement. It may run on the already installed host watcher when the canonical main script is updated. No second disk watcher was installed.
