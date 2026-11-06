# Ozzyl Billing — Independent post-release UX, Finance and Host Safety QA
**Date:** 2026-11-07 (Asia/Dhaka)
**Application source/build:** `5e14863` (same Fastify/React code as `cc33dd6` / `70646b0`)
**Latest host watchdog source verified:** `70646b0`
**Scope:** Read-only production/host smoke plus isolated disposable PostgreSQL and localhost Chrome, no live billing/stock changes.

## Why this review
The owner requested continued UX refinement and production validation after Product Cost, inline category, Staff/Settings simplification, actionable Due/Delivery, Customer-to-Bill, and print/template releases. The operating host simultaneously received backup/storage alert retry fixes. No broad rearchitecture, new migration or new staff approval layers are warranted.

## Independently performed on 2026-11-07
1. `npm run typecheck`: PASS.
2. `npm run build`: PASS, Vite main JS **621.93 kB / 164.64 kB gzip**, CSS **289.56 kB / 55.17 kB gzip**. Existing >500 kB chunk warning remains; not a runtime failure.
3. `npm audit --omit=dev --audit-level=high`: **0 vulnerabilities**.
4. On `cc33dd6` application code (identical application code to later `70646b0`):
   - `OZZYL_RETAIL_BROWSER_QA=ux npx tsx scripts/verify-retail-qa.ts`: **5/5 Chrome PASS**. Owner product creation with single save cost+price+category+opening stock, Owner-only cost, Staff compact filters and Settings permission, Customer-to-Bill, partial-delivery status/progress, refund/invoice/billed print.
   - `OZZYL_RETAIL_BROWSER_QA=tracked npx tsx scripts/verify-retail-qa.ts`: disposable PostgreSQL **100 PASS / 0 FAIL / 4 environment-gated SKIP**, **6/6 Chrome PASS** (advance, installments, delivery, A5 receipt, mobile, owner/cashier boundaries).
   - `OZZYL_RETAIL_BROWSER_QA=1 npx tsx scripts/verify-retail-qa.ts`: repeat disposable PostgreSQL **100 PASS / 0 FAIL / 4 gated SKIP**, **17/17 Chrome PASS** split into 10, 3 and 4 test batches (billing, staff, expenses, invoice/POS/BLE, discount, refund, subscription).
   - Thus **28/28 distinct, relevant Chrome tests PASS** (5+6+17). Opt-in skipped tests are **not** included in these PASS counts.
   - Each disposable QA database ran **20 ordered migrations twice** (20 applied then 20 skipped), independent local dump/restore **22 tables, 17 forced-RLS fixture relations**, without touching production. Local restore is **not** a real production R2 backup.
5. `npm run qa:retail:specialized`: **8/8 PASS** (private image/media 4, audit 3, QA-only tax 1) on isolated data.
6. The host watchdog changed concurrently: `70646b0` adds incident-scoped alert-idempotency; `npm run test:ops` on exact `70646b0`: **14/14 PASS** including new incident identity tests. Alert email delivery is not proven by this.
7. Current read-only production smoke:
   - App/PostgreSQL containers Healthy; Cloudflare Tunnel running.
   - Public `billing.ozzyl.com` homepage/sign-up **HTTP 200**, visible 15-day trial, no user or bill created; `/api/ready` PASS.
   - Live running `/app/dist/server/server.js` **SHA-256 exactly matches locally built application**:
     `742a00f8884e15ed0a7f19f51e80d0d4e6d6b882cb8325d4a2f80d5943129329`.
   - Host storage `/data`: **124.05 GiB free (9%, healthy)** against dual minimum 20 GiB AND 5%. Space is shared with other projects; no cleanup performed in this review.
   - Watchdog cron checker: `ALREADY_ALIGNED`; daily backup schedule preserved, no new cron or rescheduling.
   - Backup watchdog from production checkout reported **HEALTHY** with verified past backup marker; standalone invocation had `notificationConfigured:false` because it did not include cron-specific recipient. Previous reviewed canonical cron has a configured recipient, but real external provider delivery of failure/recovery remains unverified.

## Deployment/risk classification
- **No code fix or database schema change required by this QA.** Application bytecode already matches Production; therefore no rebuild, deploy, image switch or migration was done.
- No real Owner/Cashier production financial transaction was created; authenticated owner/cashier UX was exercised against isolated localhost QA. Real merchant-operational UAT is still open.
- Physical POS58/POS80/A4/A5 hardware, thermal cutter/Bengali printhead, nonempty **real** product media restore, end-to-end R2 recovery incident and actual notification delivery are **not certified** by local mocks or health checks.
- Historical cost/COGS, full bank-provider refund reversal, tax-on-tracked and advanced cashflow reconciliation are separate policy/finance scopes.
- Avoid new production edits just to increase test counts or repeat unchanged application releases. Keep rollback images and encrypted R2 daily job.

**Verdict:** Current Product Cost/Staff/Delivery/Customer UX and normal billing paths pass independent local regression; running application is healthy and compiled-code-equivalent. Host safety logic passes its latest code tests. No deployment needed for this report.
