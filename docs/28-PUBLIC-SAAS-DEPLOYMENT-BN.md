# Ozzyl Billing — Public SaaS (5 November 2026)

**One codebase, one permanent SaaS deployment.** Limited initial functionality, no separate MVP fork. Do not add inventory or MFA.

## Site and sign-up
Public: https://billing.ozzyl.com/
Direct signup: https://billing.ozzyl.com/#signup
Verified owner email -> new shop (14-day trial) -> invite cashier -> bill + receipt -> authorized reports. Two roles: Owner / Cashier. Automatic paid subscription charging is not offered yet; manual subscription extension only. No NBR fiscal invoice certification claim.

## Production
Canonical Docker Compose file: compose.yml, dedicated PostgreSQL 18 volume, app available locally at 127.0.0.1:18788, named Cloudflare tunnel ozzyl-billing-public to internal app:8788; no public PostgreSQL or direct app host port. Credentials are outside Git in private .env.production with chmod 600.

Deploy on the authorized host:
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
User cron: daily 03:25 SERVER time; logs/offsite-backup.log. Monitor logs and latest object age.
KEEP the encryption key separately and securely off host. Without that key, R2 encrypted data cannot be restored after a server loss.
R2 CLI authentication uses the host's existing authenticated Wrangler. Ensure the credential stays valid for unattended daily work. Restore script currently supports backup files up to 256 MiB; extend safely when production grows.

## Release and scope
Run npm run verify:release-local before production changes: TypeScript, PostgreSQL/API/unit tests, Chrome E2E, local restore, npm audit. GitHub private main is source backup only and Actions are disabled.
No inventory, multi-branch, due ledger, expense/profit, subscription payment gateway, silent printer driver, or advanced MFA. Cash/mobile/bank transfers are manually recorded, not automatically verified. Browser 80mm printing needs physical shop test. System is a general receipt app, not NBR-certified fiscal e-invoicing.
