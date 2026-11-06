# 10 — Local development operations / future pilot deployment
**Current status, 2026-11-06:** This started as a planning document. Current source is Docker/Fastify/PostgreSQL with Cloudflare Tunnel; use AGENTS.md standing authorization, [public runbook](28-PUBLIC-SAAS-DEPLOYMENT-BN.md), [retail recovery evidence](retail-release-recovery-gates-20261106-BN.md) and [Engineering guardrails](50-ENGINEERING-GUARDRAILS-BN.md). Proposed environments/variable names below are historical examples, not live configuration instructions. Production role/schema/backup freshness must be inspected; source or old PASS logs alone cannot certify them.

**Open operational work:** F1 migration tracking; F2 full app-role/current-table restore certification; F6 DB resource budgets/retries. Daily logical dumps are not PITR; define RPO/RTO. Product-media retention and DB/media archive caps require growth planning. Documentation-only local merge does not call for live migration, backup invocation or production restart. Runtime changes retain existing release gates.

## Local-first policy
All Git branches/worktrees and tests happen on the local server. GitHub private repo is only an offsite source mirror. Do not create .github/workflows, use GitHub Actions or runners. Code pushing is not deployment.
Development uses Docker Compose with a new dedicated project name and port mapping to avoid collision with running NexoPOS containers, PostgreSQL in disposable DB, Fastify API and Vite web. Never reuse existing POS production DB/volume or secrets.

## Proposed environments
- Local dev: synthetic shop A, shop B and demo staff; sample fake bills.
- Local QA: isolated Postgres and browser with fixtures, no customer data.
- Future pilot prod: owner-selected VPS/managed DB and reverse proxy/TLS; explicit separate permission required.

## Secrets
Example variable names (NEVER values): DATABASE_URL, SESSION_SECRET, APP_URL, SMTP_URL, BACKUP_BUCKET, BACKUP_KEY, RESTORE_KEY. Use .env.example of safe placeholder names only; .env ignored by Git. Rotate if accidentally exposed.

## Deployment runbook (future)
Pinned Node LTS image and DB schema -> local build/test -> build immutable image -> backup and independently restore -> QA smoke -> owner release authorization -> controlled limited deploy -> smoke store login/bill/receipt/owner report -> monitor and rollback plan. No GitHub deployment trigger.

## Backup and recovery
PostgreSQL encrypted snapshots or physical PITR where available + periodic logical dump, encrypted separate offsite R2/S3 bucket/identity distinct from HMS/NexoPOS. Recovery identity separate and least privilege. Test restore into a clean NEW DB; verify invoice and payment sums, subscriptions, tenant segregation, audit and counters. Never call backup effective just because an upload succeeded.

## Monitoring
p95 bill POST latency, 4xx/5xx, DB pool wait, duplicate key replay, failed receipt rendering, subscription expiry mismatches, denied owner-report access, backup age, disk, memory. Alert if unexpected void or total mismatch. Structured logs without credentials/PII.

## Performance
Use indexes (shop_id, issued_at) and (shop_id, cashier_id, issued_at), bounded date ranges/pagination. Avoid Redis/cache until measured. Don't add artificial error-generating timeouts; isolate slow email/report work. Ensure reports don't block checkout.

## Incident responses
Duplicate bill: do not delete; preserve evidence, owner void correction. Outage after post: safe replay. Printer down: reprint existing bill. Cross-tenant leak: revoke credentials, investigate, preserve logs, legal notification as applicable. Restore never applied blindly to production.

## GitHub backup limits
GitHub preserves Git history but NOT PostgreSQL data, user uploads, secrets or production deployment artifacts. Back up DB separately.
