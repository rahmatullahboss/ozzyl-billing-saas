# Ozzyl Billing SaaS — Customer, Credit/Due & Delivery Production Release

**Deployment date:** 2026-11-06 (Asia/Dhaka)
**Source/deployed app:** `347a69a94a7819e30f8ecaad07704371c4664204`
**Repository:** `rahmatullahboss/ozzyl-billing-saas` private `main` (non-force push)
**Runtime:** Fastify + React/Vite + PostgreSQL 18 on existing Docker/Cloudflare Tunnel VPS. No Hono/D1, worker, new ledger, or heavy approval system.

## Functional scope
- New billing requires customer name and Bangladesh mobile, address optional; cashier can search/create, owner can manage history; older invoices remain readable without customer links.
- Normal checkout remains one fully-paid immediate flow. Credit/due/delivery controls are **optional**.
- Credit memo can record full, partial or zero payment; later payment events are idempotent and bounded by outstanding due.
- Products may be handed over today, later or in multiple stages; physical stock, reserved stock and delivered quantity remain distinct.
- Owner manages installments and delivery; cashier can create own memo and read their own today's detail only.
- Receipt/print uses selected shop Settings profile (POS58/80, A5, A4, Letter); discount snapshot/payment evidence preserved. No QR or VAT fiscal certification claims.

## Independent QA
- Base candidate `9baa225`; separate QA correction `c9fc3ae` added customer fields to four outdated test fixtures and made order test use the runner's own randomly named local PostgreSQL database.
- Clean combined merge `347a69a` (no conflict, no production code altered by QA fix).
- `npm ci`, `npm run typecheck`, `npm run build`, `npm run test:ops`, production dependency audit: PASS, 0 high vulnerabilities.
- Isolated local PostgreSQL migrations twice + tests: **94 PASS / 0 FAIL / 4 env-gated SKIP**; 21-table local restore and 16 forced-RLS legacy manifest PASS.
- Chrome: **17/17 retail regression** + **6/6 tracked/customer browser acceptance** on isolated disposable DB. Exact merged source reran the 6 tracked/customer tests and passed.
- Author's separate R02/R06/R09 specialized QA: 8/8 PASS with 0 SKIP. Four other opt-in runs remain SKIP in the independent generic command; do not count skips as passed.

## Live production gates (performed in order)
1. Existing app healthy and public smoke PASS.
2. Tagged previous Docker image `ozzyl-billing:rollback-pre-credit-customer-20261106`.
3. Clean merged source `347a69a` built as `ozzyl-billing:public`.
4. Fresh **pre-migration** encrypted R2 backup `ozzyl-billing-2026-11-06T15-32-04.542Z-05cb0e6e.pgc.gcm` verified by R2 download checksum and independent restore.
5. Restored-production-copy preflight: two candidate migration attempts; 13 baseline financial/stock fingerprints unchanged, 19 FORCE-RLS, least-privileged app role, two-tenant RLS and 10 original invoices PASS. No live mutation in preflight.
6. Controlled `docker compose --profile setup ... run --rm --no-deps migrate`: **2 applied, 17 skipped, 19 ledger entries**, `sha256+advisory-lock+transaction`. Live schema now contains migrations 022 Customer and 023 Order.
7. Live read-only PostgreSQL verification: `19|10|0|0|19|t|f|f` = migrations|existing invoices|customers|handovers|forced RLS|handover SELECT|handover DELETE|app permission to migration ledger.
8. App-only `docker compose ... up -d --no-deps --no-build --force-recreate app`; PostgreSQL and tunnel not recreated.
9. App/Postgres containers Healthy; `/api/ready` PASS; live homepage/signup, public 15-day trial PASS.
10. Container assets verified: Customer Management, optional deferred checkout, installments, partial handover and printer profiles. Anonymous customer/order endpoint requests returned HTTP **401**.
11. Fresh **post-deploy** encrypted R2 backup `ozzyl-billing-2026-11-06T15-34-24.649Z-3925a92f.pgc.gcm`: checksum MATCH + independent restore PASS.
12. Post-deploy restored-production-copy preflight: **16 baseline fingerprints unchanged**, migration replay twice PASS, 19 FORCE-RLS, app least-privilege, cross-tenant probe and original 10 invoices PASS. Archived SHA-256 `d914870d9528d57bd447dbbe12bbbb8847f1036483667fc596d4d9f69f52f50d`. Production untouched by this probe.

## Remaining controlled limitations
- **Hardware UAT:** physical 58/80mm thermal and selected A4/A5 device margin, cutter, and Bengali font are not yet certified; browser/PDF & BLE mock tests passed.
- **Media:** active production media object/reference count was 0 at release; no nonempty *real* media restore could be proven. Synthetic single-object R2 recovery previously passed, but real media recovery remains pending future uploads.
- **F4:** historical refund-date cash outflows and complete cash-flow vs sales reconciliation remain a separate finance scope; sale-issued, received-by-payment-event and outstanding must not be conflated.
- **F5–F9:** DB domain guards, bounded database waits/retries, extreme aggregate precision, counter privileges and module boundary follow-up remain open. Do not add a second ledger or worker for ordinary checkout.
- **Notification:** Backup watchdog Healthy but `notificationConfigured=false`; set an approved alert recipient to receive failure emails.
- **Capacity:** main JS bundle approx. 612 kB, and production p95/performance/physical print tests are still pending.

**Final classification:** Application source in GitHub `main`, new schema applied, app deployed and read-only public/security/recovery smoke PASS. The above limitations are explicitly not certified. Do not interpret QA synthetic transactions as live production evidence.
