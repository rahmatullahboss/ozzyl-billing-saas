# Ozzyl Billing — Incident-scoped backup/disk alert idempotency

**Date:** 2026-11-07 (Asia/Dhaka). **Scope:** Billing host watchdog only. No API, PostgreSQL schema, invoice, billing, media, cron timing or Docker image change.

## Reproduced risk
Existing Resend `Idempotency-Key` was computed from alert kind, latest backup/storage status and a six-hour time slot. A storage LOW→HEALTHY→LOW sequence inside the same slot could generate the **same key for two different incidents**; if the notification body differed, the provider could deduplicate or reject it. [Previous retry fixes](62-20261107-WATCHDOG-PENDING-FAILURE-RETRY-BN.md) already persist failed warning/recovery state, but did not distinguish provider keys by incident.

## Narrow implementation
- Persist optional `backupIncidentId` and `storageIncidentId` in the existing restricted watchdog state file. A fresh transition to unhealthy starts a new incident; retries and recovery attempts retain it until successful recovery. Older state JSON without these fields remains readable.
- A provider idempotency key now includes notification kind, incident identity, six-hour reminder slot **and the exact email payload (from/to/subject/body)** (hashed). Thus replaying the same request uses the same key, while a new incident or changed payload cannot collide with an old key.
- Warning/recovery retry, six-hour reminders, backup freshness, disk thresholds, recipient settings and canonical cron path remain unchanged.
- No real alert was sent; no production backup, database or any other project was modified.

## Acceptance
- `npm run test:ops`: **14 PASS, 0 FAIL, 0 SKIP**. New tests cover same-slot incident separation, stable retry identity and distinct payload/slot keys.
- `node --check scripts/backup-watchdog.mjs`: PASS.
- `npm run storage:preflight`: HEALTHY (123.47 GiB / 8.96% free at test time).

## Release boundary
This changes a host-side script, not the running billing container. The existing scheduled watchdog invokes the canonical **main** checkout script by absolute path. After fast-forward main integration, the next scheduled run uses the changed script without altering cron, logs or secret environment. Verify cron alignment read-only. The future actual incident email delivery is **not certified** by offline unit tests. Keep R2 backup schedule and other services untouched.

## Remaining
- Real Resend acceptance/delivery for a genuine outage and recovery, with no forged incident or production space exhaustion.
- Monitor next actual scheduled invocation and host logs; continue capacity planning without destructive cross-project cleanup.
- Independent nonempty image-media restore, physical printer acceptance and authenticated merchant UAT.
