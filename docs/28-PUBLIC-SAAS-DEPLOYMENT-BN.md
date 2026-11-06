# Ozzyl Billing — Public SaaS (5 November 2026)

**One codebase, one permanent SaaS deployment.** Limited initial functionality, no separate MVP fork. Do not add inventory or MFA.

## Site and sign-up
Public: https://billing.ozzyl.com/
Direct signup: https://billing.ozzyl.com/#signup
Verified owner email -> new shop (14-day trial) -> invite cashier -> bill + receipt -> authorized reports. Two roles: Owner / Cashier. Automatic paid subscription charging is not offered yet; manual subscription extension only. No NBR fiscal invoice certification claim.

## Production
Canonical Docker Compose file: compose.yml, dedicated PostgreSQL 18 volume, app available locally at 127.0.0.1:18788, named Cloudflare tunnel ozzyl-billing-public to internal app:8788; no public PostgreSQL or direct app host port. Credentials are outside Git in private .env.production with chmod 600.

Deploy on the authorized host (after fresh encrypted R2 backup + restored-production-copy migration rehearsal):
0. Run read-only `npm run storage:preflight` from reviewed source; **stop the release** if `/data` is below 20 GiB or 5% free. This must not stop regularly scheduled backups; no automatic disk cleanup.
1. docker compose --env-file .env.production -f compose.yml build app
2. docker compose --env-file .env.production -f compose.yml up -d postgres
3. docker compose --env-file .env.production -f compose.yml --profile setup run --rm migrate
4. docker compose --env-file .env.production -f compose.yml up -d app tunnel

Verify local API readiness: curl -fsS http://127.0.0.1:18788/api/ready
Verify signup status: curl -fsS http://127.0.0.1:18788/api/public-config
Verify tunnel connections: cloudflared tunnel info ozzyl-billing-public

Cloudflare Managed Challenge can block automated datacenter-origin curl requests. Human browser access requires separate test; do not weaken another project's Cloudflare security rule.

## Email
Production uses server-side Resend key and verified sender Ozzyl Billing <no-reply@ozzyl.com>. Signup email verification, staff invitation, password reset links are short-lived and single use; tokens are stored as hashes. Secrets never enter frontend or Git.

## Recovery
Daily AES-256-GCM encrypted PostgreSQL dump uploaded to private R2 bucket ozzyl-billing-backups. Script: node --env-file=.env.production scripts/backup-offsite.mjs
The script downloads a copy from R2, compares SHA-256, restores to a disposable isolated PostgreSQL container and checks forced RLS.
User cron: daily 03:25 UTC (09:25 Bangladesh) for encrypted offsite backup; a separate two-hourly watchdog checks **verified restore freshness AND shared `/data` capacity**. Use `npm run test:ops`, [storage/cron safety documentation](60-20261106-HOST-CAPACITY-CRON-SAFETY-BN.md) and [daily runner + alert delivery QA](63-20261107-BACKUP-CRON-ALERT-DELIVERY-BN.md). Keep backup and watchdog log streams restricted. A Test Only monitoring message received a provider-level `delivered` event; actual future failure/recovery alert delivery still requires observation. The previous runner directory and verified archives must not be deleted.
KEEP the encryption key separately and securely off host. Without that key, R2 encrypted data cannot be restored after a server loss.
R2 CLI authentication uses the host's existing authenticated Wrangler. Ensure the credential stays valid for unattended daily work. Restore script currently supports backup files up to 256 MiB; extend safely when production grows.

## Release and scope
**Standing owner release authorization (2026-11-05):** For every qualified update, run the full local verification (TypeScript, PostgreSQL/API/unit, Chrome E2E, local restore, dependency audit), non-force merge the verified source to `main`, push `origin/main`, and deploy to the existing dedicated Docker/Cloudflare server without re-asking. **Before the live migration/runtime change**, run encrypted offsite R2 production backup and independent restore. After deploy verify app/DB health, forced tenant RLS, HTTPS homepage, public signup and backup/restore. If any gate fails, stop and report instead of shipping blindly. GitHub private main is source backup only; Actions and auto-deploy hooks remain disabled.
Limited optional per-product piece-stock ON/OFF, internal Code 128/QR labels, scanner billing, **Customer Management, optional credit/advance, due collection, and partial/later delivery** are included (see releases 52 and 59). No full general ledger, suppliers/AP, subscription payment gateway, silent printer driver, or advanced MFA. Cash/mobile/bank transfers are manually recorded, not automatically verified. Physical printers/scanners still need shop UAT. System is a general receipt app, not NBR-certified fiscal e-invoicing.
