# Public SaaS Smoke + Offsite Backup Reliability — 2026-11-05

**Backend:** Fastify/Node.js. Hono migration remains paused. The live Production app is at https://billing.ozzyl.com/.

## Fixed public browser smoke
- `node scripts/public-check.mjs` now waits for DOM content and **explicit React-rendered UI**, rather than `networkidle`. Cloudflare analytics beacons and long-running requests can prevent the network from becoming idle even when the app works.
- Verifies homepage HTTP 200, Ozzyl Billing title, public API configuration, signup available with 14-day trial, landing CTA navigation, direct signup URL in a **fresh tab**, and signup heading on mobile viewport.
- No real account, staff invitation, email, payment or invoice is created.
- A same-document hash navigation may give `page.goto()` a null response. The fresh-tab check prevents this from being incorrectly reported as a failed HTTP request.
- Full shop/owner onboarding and financial write-path acceptance must still be performed with a **consenting test merchant**, not silently against live users.

## Production backup Cron issue and repair
The previously installed daily cron entry pointed to `logs/offsite-backup.log` but the `logs/` directory did not exist. The redirection would fail before backup execution. It has been fixed on the running host:
- `/data/pos/ozzyl-billing-production/logs/` created with mode `0700`.
- `logs/offsite-backup.log` created with mode `0600`.
- The preexisting billing crontab entry now includes `mkdir -p logs && chmod 700 logs` before launching the backup, preserving all unrelated cron jobs.
- Schedule: **03:25 UTC**, which equals **09:25 Asia/Dhaka** (server timezone is UTC). Keep the VPS host timezone in mind if migrating.
- Ran the scheduled backup command manually with its actual log redirection. Observed `OFFSITE BACKUP PASS`, encrypted archive upload to the **private** `ozzyl-billing-backups` Cloudflare R2 bucket, matching SHA-256 after download and isolated PostgreSQL restore.
- The first future autonomous cron run has NOT yet occurred since the repair. Do not claim daily scheduling has been independently observed until a subsequent daily entry appears in the log.

## Check on this host
```sh
cd /data/pos/ozzyl-billing-production
node scripts/public-check.mjs
docker compose --env-file .env.production -f compose.yml ps
crontab -l | grep backup-offsite
tail -n 5 logs/offsite-backup.log
```

**Operational monitoring remains incomplete:** there is no configured external alert when daily backup fails, the host stops, R2 credentials expire, or a backup becomes stale. Build that before depending on unattended operation for paying merchants.

## Remaining go-live acceptance
- Genuine merchant signup -> external mailbox verification -> owner login -> invite cashier -> cashier billing -> stock deduction and one-time void/reversal; compare against expected receipts and balances.
- Actual Bluetooth/USB thermal 58/80 mm printer, A4/A5 print, Code128/QR label and scanner first-scan testing on 203/300 DPI devices.
- Resend delivery and bounced/suppressed recipients, verified working mailbox.
- End-to-end production-write UAT and alerts for failing automated backup.
- Subscription payment remains manually renewed; no automated gateway.
- Keep secrets, encryption key, and private PostgreSQL off the public frontend and Git. A separate secure copy of the R2 encryption key is vital for disaster recovery.

This repair does not change the Fastify API, PostgreSQL billing data, Cloudflare Tunnel, production Docker image, or other projects.
