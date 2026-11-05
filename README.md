# Ozzyl Billing SaaS — Public Billing Platform

**Updated:** 2026-11-05. **Status:** Canonical Public SaaS Docker/Cloudflare deployment at billing.ozzyl.com. Signup, trial, verified owner login, cashier invitations, billing and reports use the SAME codebase. Backups in private R2 with independent restore checks. Physical thermal printer and public human-browser signup acceptance remain to be verified. See [public release runbook](docs/28-PUBLIC-SAAS-DEPLOYMENT-BN.md).

## Owner's revised instruction (single source of truth)
**The same Fastify billing SaaS includes an owner-authorized basic optional per-product piece-stock, barcode and label module (merged to `main` and deployed on 2026-11-05). No purchases, warehouse transfers or supplier management.** Staff can create and reprint only their permitted bills and see a limited today's summary; only the shop OWNER can view complete revenue totals, historical reports, all-staff analytics and financial exports. Build quickly and correctly. Advanced inventory can follow later without forcing an unrelated redesign.

## V1: what is in
- Public multi-tenant signup requiring email verification; 14-day shop trial, owner login, email-only cashier invitation, password setup via single-use link and password recovery; production email via verified Resend domain.
- Free-text invoice line: item/service description, quantity, unit price, line amount. **Reusable product name/SKU/price shortcuts, optional per-product stock ON/OFF, POS barcode scan and 1D/QR labels. No purchases or supplier module.**
- Create/commit bill, automatically assigned unique invoice number, server-authoritative total, simple payment modes (cash/manual mobile/bank record; external verification not claimed), print/reprint receipt.
- Owner-only report infographics: date-range revenue and invoice KPIs, Bangladesh-time daily sales trend, employee and payment-method comparisons, void/correction and **CSV export**; employees denied those APIs. **Revenue is not profit** because purchases/costs are not tracked.
- Staff default: create bill; view/reprint own today's bills; own today summary only. Other staff and owner reports denied by API. Optional owner-controlled today-store aggregate is **future**, not implemented.
- Audit, owner-only void, idempotency/retries, data isolation and minimal SaaS expiration/renewal enforced on server. **SaaS payment verification is NOT implemented; platform admins only manually extend subscription with audit.**
- Simple cash/money paid vs due **V1 policy**: first pilot requires fully-paid invoices; optional due/customer ledger is Phase 1.1 and must not block initial launch. Expenses and net profit also deferred.
- Ordinary merchant receipts only; specific VAT/NBR-certified invoices require separate legal/regulatory check.

## V1 intentionally NOT in
NO advanced inventory, warehouse, variants, purchase/AP, suppliers, shifts, expense accounting, salary, multi-branch, online PSP, subscription auto-charge, customer due ledger, offline sale, restaurant KOT, pharmacy, full accounting, paid native printer adapter, or GitHub Actions/CI. Physical device scanning/printing still requires UAT.

## Tech choice
TypeScript strict; Vite + React frontend, Fastify Node API, PostgreSQL 18; one modular monolith, Docker Compose isolated local database. **Tested locally with Node 22.23.2** and npm lockfile. No microservices.

## Local / GitHub workflow
- Local project: /data/pos/ozzyl-billing-saas — wholly independent of NexoPOS sources.
- GitHub remote: **private code-backup only**. NO GitHub Actions, workflows, runners, GitHub CI/CD or automated deployments.
- Local Git is source of truth for work: task branch / optional git worktree from updated local main, local build/tests, independent review, local non-force merge main, then push ONLY main to GitHub as remote backup. **Owner granted standing production release authorization on 2026-11-05:** after successful release tests and fresh encrypted production R2 backup with independent restore, deploy qualified changes from main to the existing Docker/Cloudflare server without asking for a new approval; verify post-deploy health, signup and permissions. Stop and report if any safety gate fails. No GitHub Actions/automatic CI/CD.
- Do not edit/delete any sibling POS directories, NexoPOS code, data, secrets or backups.
- **Verified GitHub remote:** https://github.com/rahmatullahboss/ozzyl-billing-saas (PRIVATE, main pushed by gh CLI; GitHub Actions DISABLED via repository settings API).

## Read order
**বাংলায় শুরু:** [START-HERE-BN.md](START-HERE-BN.md). Then 00 Executive decisions, 01 PRD, 02 Architecture, 03 Data model, 04 Billing workflow, 05 Subscription, 06 API, 07 UI/printing, 08 Security/legal, 09 Local QA, 10 Ops, 11 Agents, 12 Future modules, 13 Research sources, 14 UAT, 15 Starter steps, 16 Comparison, 17 Risk/timebox, 18 Local Git workflow, 19 Secure bill posting, 20 SQL/RLS blueprint, 21 Local QA runbook.

## Local development quick start
Local server only: 
1. Start isolated QA database and mail capture: set OZZYL_BILLING_OWNER_PASSWORD in your local shell, then run `docker compose -f compose.dev.yml up -d postgres mailpit`. Both database and Mailpit ports are bound to localhost only.
2. `npm ci` and `npm run db:migrate` (with local DB environment configured).
3. In terminal A `npm run dev:api`; in terminal B `npm run dev:web`.
4. Visit `http://127.0.0.1:5175`; create only synthetic owner/cashier addresses. Verify email and invitation links in local Mailpit UI `http://127.0.0.1:55493`. **Do not use real customers or publish QA credentials.**
5. `npm run verify:local` runs TypeScript, real PostgreSQL API/role tests, unit tests, Vite build, desktop and mobile Chrome E2E. `npm run verify:release-local` additionally runs isolated PostgreSQL restore and production dependency audit.

## Implementation references
- [Open source reuse review](docs/22-OPEN-SOURCE-REUSE-REVIEW.md): official checked MIT projects and license approach.
- [M1 local QA result](docs/23-M1-LOCAL-IMPLEMENTATION-STATUS.md).
- [M2 Chrome, CSV, staff access and restore](docs/24-M2-LOCAL-QA.md).
- [M3 Super Admin / subscription extension](docs/25-M3-PLATFORM-SUBSCRIPTION.md).
- [Resend transactional email provider and local SMTP QA](docs/26-RESEND-EMAIL.md).
- [M4 Verified email, staff invitations and password recovery](docs/26-M4-IDENTITY-LOCAL.md).
- [Historical one-shop pilot runbook](docs/27-STORE-PILOT-MVP-BN.md); superseded by the canonical public deployment.
- [PUBLIC SaaS deployment & encrypted R2 backup](docs/28-PUBLIC-SAAS-DEPLOYMENT-BN.md) — same codebase, open verified-email signup. **No MFA or inventory.**
- [Reusable product catalog, shop logo and multi-paper invoice templates](docs/29-CATALOG-PRINT-DESIGN-BN.md).
- [Owner-only visual reports and daily sales trends](docs/31-REPORT-INFOGRAPHICS-BN.md).

- [Fastify finalization, VPS/Cloudflare hybrid options, QA schema grants preflight and production release runbook](docs/34-FASTIFY-FINALIZATION-BN.md) — current backend remains Fastify; Hono migration archived.
- [Public signup browser-smoke repair and private R2 backup cron reliability](docs/35-PUBLIC-SMOKE-BACKUP-CRON-BN.md) — read-only HTTPS smoke, verified restore, cron logging and remaining monitoring work.
- [Super Admin subscription dashboard, manual renewal history and backup watchdog](docs/36-PLATFORM-SUBSCRIPTION-OPS-BN.md) — server-side shop search/filter/pagination; deployment requires an explicitly approved verified admin account and notification destination.

## Launch gate
Two synthetic shops, each owner+employee, create a fully-paid bill -> print -> correct/void (owner only) -> owner reports -> cashier restricted summary; tenant/role adversarial tests, retry test, backup independently restored. NO release claims until actual evidence.
