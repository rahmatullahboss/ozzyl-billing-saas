# Ozzyl Billing — Fastify Production Finalization

**Owner decision (2026-11-05):** Keep **Fastify 5 + Node.js + React/Vite + PostgreSQL 18**. VPS-ready Docker remains the canonical backend. Cloudflare currently provides DNS/HTTPS/WAF and a private Tunnel to the app. The Hono/Workers experiments are archived on separate feature branches; DO NOT merge, deploy or resume them without a new owner instruction.

## Supported deployment choices
**Recommended now:** Cloudflare -> HTTPS/Tunnel -> Fastify + React static files on VPS/Docker -> PostgreSQL on the same private VPS (no public DB port). One same-origin app, no second frontend service.

**Optional hybrid later:** Cloudflare static React frontend at the original domain -> same-origin `/api/*` routed securely to VPS Fastify (through controlled reverse proxy/Tunnel) -> PostgreSQL on VPS. This is NOT a requirement for the first release. If the VPS/database is down, static UI may still load but API, signup and billing will be unavailable. Preserve cookie, Origin/CSRF, Cloudflare connecting IP, no-cache API responses, status/error codes and upload limits.

## Integrated Fastify features
- Open verified-email store signup, 14-day trial, cashier invitations and owner-controlled membership/permissions.
- Immutable transaction-safe integer-poisha bills, idempotent retries/concurrency protection, Owner void, Owner reports/CSV, Super Admin manual subscription renewal.
- Per-shop product catalog, optional per-piece tracked stock with append-only audit movement history, SKU and Code128/QR print, scanner and label size presets/custom dimensions.
- Invoice Studio with six printable templates plus A4, A5, Letter, 58mm & 80mm POS; shop branding/logo/contact, desktop/mobile responsive UI.
- Public landing page and Owner report infographic/dashboard.
- AES-256-GCM PostgreSQL backup to a *private* Cloudflare R2 bucket with local download/restore validation. Payment gateway/automatic paid-subscription charging and actual physical printer/scanner QA remain pending.

## QA test incident: why two permission errors were found
The integrated schema (`005_catalog_receipts.sql`, `006_stock_barcodes.sql`, `007_invoice_templates.sql`) was already present in the **synthetic QA** database, but some application-role GRANT permissions were stale. The combined API/stock integration test initially failed with PostgreSQL `permission denied` for `catalog_products` and `stock_movements`.

Running the *additive, idempotent* local QA migration `npm run db:migrate` restored the correct grants. The tests then passed **15/15**.

Permanent guard: `npm run verify:local` (hence `npm run verify:release-local`) now calls `npm run qa:prepare` first. It:
- REJECTS production mode, remote hosts, wrong DB roles, wrong DB name and any port except the dedicated local **127.0.0.1:55492**.
- Replays the canonical additive migrations on the local synthetic QA DB only.
- Asserts minimum required catalog/stock/table/column/sequence permissions, confirms **NO UPDATE** permission on immutable stock movement history and verifies forced RLS on 5 core tables.
- Fails the release gate immediately on permission/schema drift; it will never migrate Production during the QA test script.

## Deployment runbook — only after local QA PASS
1. Coordinate with other working branches (Stock/Invoice/Landing). Never force-push, overwrite another agent's worktree, or merge unfinished Hono code. Merge from the latest reviewed Fastify `main` only.
2. Run `npm run verify:release-local` on the exact source commit, including 15/15 API/unit, 12/12 Chrome E2E (eight spec files), isolated PostgreSQL restore and npm audit.
3. From the *currently authorized running Production directory*, run `node --env-file=.env.production scripts/backup-offsite.mjs`. It must upload a new encrypted PostgreSQL backup to R2, re-download and independently restore. **Keep the encryption key safely outside the server.**
4. Compare Production schema against expected migration state **without writing any data**. Confirm `sql/005`, `006` and `007` are additive, that customer invoice counts will not be changed and prepare rollback plan for both application image and schema. Never run synthetic QA tests on the real DB.
5. On the one canonical VPS/Docker production project, build the tested Fastify image, apply `npm run db:migrate` only via controlled Docker `migrate` profile with owner connection, and recreate the `app` service **only**. Keep the existing Postgres volume, Tunnel, R2 and other SaaS containers.
6. Verify health/readiness, `/api/public-config`, real public HTTPS Chrome page, correct current compiled asset hashes, a real approved-owner login, shop catalog/stock read permissions, and a physical printer/scan test. Do NOT create synthetic customer invoices in Production.
7. Re-run encrypted offsite backup/restore after migration; verify scheduled daily backup and failure monitoring. Release is not complete if backups or access control fail.
8. GitHub private `main` may be pushed only after reviewed merge and local QA; GitHub Actions remains disabled. Never commit `.env.production`, passwords, secrets, or real customer data.

## Still pending outside software QA
- Physical USB/BT scanner, 203/300dpi Code128 and QR labels (38x25 and custom 50x30mm, measured and first-scan checks); 58/80mm cutter, printer drivers, Bengali fonts and long A4 invoice physical checks.
- SMTP/Resend recipient mailboxes and bounce/suppression monitoring; a valid mailbox is required before marking onboarding operational.
- External payment gateway automatic subscription billing has not been implemented. Platform Admin can manually extend the trial/term.
- Additional business modules (purchases, supplier/AP, profit/expenses, customer dues, offline POS) remain intentionally out of scope unless requested.

## Result
**Fastify remains the source of truth.** The QA migration issue is now covered by a repeatable preflight gate; do not confuse local synthetic QA PASS with approval of physical hardware or an unverified remote Production deployment.
