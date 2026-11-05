# Ozzyl Billing SaaS — Super Admin Subscription & Backup Operations

**Date:** 2026-11-05. Same public SaaS, **Fastify + React/Vite + PostgreSQL**. Hono migration remains PAUSED. This release has no automatic payment gateway, no subscription charging and no merchant financial data access from the Platform control plane.

## Super Admin features
- Dashboard at **SaaS Super Admin** navigation, visible only if the authenticated user has an enabled `platform_admins` grant.
- Summary: total shops, currently active, expiring within seven days, expired; 30-day new signup count.
- Search by shop name, slug or registered Owner email; server-side pagination (20/page in UI) instead of hiding anything beyond 100 rows.
- Status filters: All, Active, Expiring within seven days, Expired.
- Renew panel: days (1–365), reason/payment reference (8–300 chars), explicit manual-approval confirmation, and expiry preview. A permanent audit record includes actor/time/old expiry/new expiry/reason.
- Audit History panel shows the last 100 changes per shop, including the approving admin's display name.
- Retry uses the **same idempotency key and identical body** if the result of a request is uncertain. Server transaction uses a row lock and audit-key deduplication, so concurrent retries cannot add renewal days twice.
- Ordinary shop Owners and Cashiers continue to receive **403** from all Platform management APIs; merchant invoices/payments never appear in Platform metadata.
- No automatic payment verification. Admins must check outside the SaaS before approving manual renewal.

### Important: initial Production Super Admin account is NOT yet provisioned
During verification, the live database had **zero enabled Platform Super Admin grants**. Do NOT automatically grant a demo account or arbitrary existing shop owner. Request the owner's **explicitly approved, already verified account email**, then from the authorized production Docker host perform a read-only eligibility check:

    cd /data/pos/ozzyl-billing-production
    node --env-file=.env.production scripts/provision-platform-admin.mjs --email=<verified-account> --reason="Owner approved SaaS subscription operator"

If the read-only check succeeds and owner approval is explicit, add `--confirm-platform-admin` to execute the controlled grant. The script rejects unknown/unverified/synthetic accounts, uses only the private PostgreSQL Docker container, and does not create any HTTP grant endpoint. Review this action carefully because Platform Admin accounts can extend subscriptions. A strong unique password and secure mailbox are essential. The earlier local-only `platform:grant` command remains intentionally blocked in production; use the audited host helper.

## Backup freshness monitoring
- The existing scheduled encrypted R2 backup remains **03:25 UTC / 09:25 Bangladesh time**, and independently re-downloads and restores the archive.
- `scripts/backup-watchdog.mjs` parses only successful **R2 checksum MATCH + isolated RESTORE PASS** log lines.
- After **04:10 UTC**, it requires a successful backup created today after 03:25 UTC; before that, it expects yesterday's. This catches a failed scheduled backup at the first monitor run after the grace window.
- Host cron watchdog can run every two hours (e.g. `10 */2 * * *`). A stale backup sets nonzero exit code and writes a restricted log.
- Optional Resend email failure/recovery alerts use the existing server-side Resend credentials **ONLY when `BILLING_ALERT_TO` is explicitly configured**. Accepts one to three addresses, never user/browser provided. Alert deduplication prevents repeated notifications more often than every six hours.
- **At verification `BILLING_ALERT_TO` was NOT configured.** Until the owner supplies the intended alert email and it is installed in the private `.env.production`, email alerts are **not active**; monitoring/log checks can still be scheduled.
- Keep backup encryption key separately and privately; R2 data cannot be restored without it.
- If the server and host itself are offline, this host-based monitor cannot send anything. For stronger disaster alerts, use a separate external uptime monitoring service in the future.

## QA and go-live verification
- PostgreSQL/API/unit tests: Platform access denial, search, expiry stats, filters, pagination, renewal idempotency and audit history.
- Chrome E2E: register synthetic QA owner, grant QA-only Platform Admin using owner DB, open Dashboard, filter, renew +10 days, verify audit and mobile layout. No real customer changes.
- Separate watchdog unit tests cover valid/invalid R2 log evidence, daily schedule grace and stale backup detection.
- Production release gate: `npm run verify:release-local`, encrypted offsite R2 backup/download/restore, source-to-main non-force merge, build and deploy only the dedicated Billing app container, public read-only Signup smoke, Platform API denial without auth, forced RLS, new backup and restore after release.

## Remaining hands-on acceptance
1. Owner-approved verified Platform Admin email **must be provided before a real admin can manage subscriptions**; do not invent it.
2. Owner-approved operational `BILLING_ALERT_TO` email required to enable out-of-band backup failure notification.
3. Physical 58/80mm thermal printer, A4/A5, Code128/QR label printer and scanner UAT require the owner's actual devices.
4. Real external mailbox deliverability check requires a working intended recipient. Resend synthetic/test destinations do not prove external inbox delivery.
5. Automated paid subscription charging is deferred by owner; renewals remain manual.

These tasks are unrelated to Hono. Keep Fastify in production.
