# Ozzyl Billing SaaS — Public Billing Platform

## 2026-11-24 — OWNER OVERRIDE: POS first, ERP in parallel

**Current commercial scope supersedes the 2026-11-23 blanket all-started-V1 rule.** Ordinary POS commercial release is independent of ERP/specialist completion. Read [POS/ERP roadmap](docs/coordination/tasks/OZZYL-POS-ERP-RELEASE-ROADMAP-20261124-BN.md), [POS commercial checklist](docs/coordination/tasks/OZZYL-POS-COMMERCIAL-RELEASE-CHECKLIST-20261124-BN.md), [ERP gap tracker](docs/coordination/tasks/OZZYL-TRADING-ERP-GAP-TRACKER-20261124-BN.md). Preserve every ongoing task, existing active capability and source evidence; do not declare unfinished work complete. Shared stock/money/auth/migration/recovery dependencies remain POS P0. Unfinished capabilities fail closed and are not marketed. A00 exclusively coordinates source-first POS dependency closure and parallel ERP integration; no duplicate engines, no blind A00 merge, no unadmitted SQL, no safety-gate bypass. **Both releases remain HOLD until independently qualified.** Historical instructions below demanding every advanced module before POS are superseded only for release scope, not safety.


**Updated:** 2026-11-09. **Status:** Canonical Public SaaS Docker/Cloudflare deployment at billing.ozzyl.com. **Verified application runtime source `68641dfb68e057be1d55de590ee06aa44caa4c26` is deployed**, including browser WebP product-photo compression and a private persistent Docker media bind mount. Build, local PostgreSQL tests, full browser QA, production readiness and encrypted R2 DB+media restore checks passed; see [product-image production release](docs/69-20261109-PRODUCT-IMAGE-DOCKER-PERSISTENT-MEDIA-LIVE-BN.md). Nonempty private media recovery with **1 object and 1 active metadata reference** has now passed an independent R2 restore; authenticated live merchant UI upload remains a separate acceptance check. Owner/cashier onboarding is optional and the Billing workspace is viewport-compact; the latest checkout optimization adds small quick-product tiles, a left-side customer strip and direct percentage/BDT discount fields. See [compact POS production release](docs/pos-quality-20261109/21-COMPACT-OWNER-CASHIER-PRODUCTION-RELEASE-BN.md) and [fast POS second-pass production evidence](docs/pos-quality-20261109/23-FAST-POS-CUSTOMER-DISCOUNT-PRODUCTION-RELEASE-BN.md). The latest responsive release additionally fits common 1024px two-column monitors within the viewport, makes customer lookup suggestions an overlay and removes redundant mobile checkout buttons; see [1024px/mobile release evidence](docs/pos-quality-20261109/25-CASHIER-1024-MOBILE-PRODUCTION-RELEASE-BN.md). The authenticated URL now follows the actual current view, such as `/app/billing` instead of stale `/login`, and browser Back/Forward/refresh restore the authorized page; see [URL routing production release](docs/pos-quality-20261109/29-AUTHENTICATED-URL-PRODUCTION-RELEASE-BN.md). Physical thermal printer merchant UAT remains separate. See [public release runbook](docs/28-PUBLIC-SAAS-DEPLOYMENT-BN.md).

## Android + global Invoice Maker roadmap (2026-11-11)

**Android implementation is already in GitHub `main` (integration `1c9997e`)**, sharing the existing Fastify/PostgreSQL API and React/Vite source. The native camera scanner, billing UI QA and internal debug APK do **not** imply a Play Store release or certified hardware printer. Future agents must read the **[Shared Web + Android Reuse-First & Update Runbook](docs/mobile/WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md)** and **extend existing code instead of rebuilding existing features**. Standalone Global Invoice Maker (Free guest + future Pro) remains separately scoped planning; do not claim that proposal is implemented or deployed.

- [Capacitor Android / Google Play requirements and no-go release gates](docs/CAPACITOR-ANDROID-PLAY-STORE-20261111-BN.md)
- [Shared Web + Android global Invoice Maker MVP and Free/Pro contract](docs/INVOICE-MAKER-WEB-CAPACITOR-20261111-BN.md)
- [A00 integration handoff, single-agent ownership and verified gaps](docs/MOBILE-INVOICE-INTEGRATION-HANDOFF-20261111-BN.md)

## Owner's revised instruction (single source of truth)
**Future agents:** read [Engineering guardrails and open F1–F9 register](docs/50-ENGINEERING-GUARDRAILS-BN.md) before backend/database/reporting/recovery work. [Architecture/database review](docs/49-ARCHITECTURE-DATABASE-REVIEW-BN.md) is a historical source review of `0a1361f`, not a claim that its findings have been fixed or live recovery certified. Current source architecture/data model: [02](docs/02-ARCHITECTURE-ADR.md), [03](docs/03-DATABASE-TENANCY.md).

**The same Fastify billing SaaS includes an owner-authorized basic optional per-product piece-stock, barcode and label module (merged to `main` and deployed on 2026-11-05). No purchases, warehouse transfers or supplier management.** Staff can create and reprint only their permitted bills and see a limited today's summary; only the shop OWNER can view complete revenue totals, historical reports, all-staff analytics and financial exports. Build quickly and correctly. Advanced inventory can follow later without forcing an unrelated redesign.

## V1: what is in
- Public multi-tenant signup requiring email verification; configurable shop trial (**15 days in the verified production public configuration on 2026-11-06**), owner login, email-only cashier invitation, password setup via single-use link and password recovery; production email via verified Resend domain.
- Free-text invoice line: item/service description, quantity, unit price, line amount. **Reusable product name/SKU/price shortcuts, optional per-product stock ON/OFF, POS barcode scan and 1D/QR labels. Owner Product Entry now supports same-form category, optional purchase cost, selling price and initial stock atomically; separate category management remains. No purchases or supplier module.**
- Create/commit bill, automatically assigned unique invoice number, server-authoritative total, simple payment modes (cash/manual mobile/bank record; external verification not claimed), print/reprint receipt.
- Customer Management (`022_customer_management.sql`, deployed): each **new** bill requires customer name and mobile; address optional. Shop-specific directory enables cashier lookup/quick create and owner search, edit/archive/restore, linked bill history and paid/total summary. Customer identity is snapshotted on the invoice; old invoices remain accessible without synthetic customer data. Live deployment evidence: [52 release report](docs/52-20261106-CUSTOMER-CREDIT-DELIVERY-PRODUCTION-RELEASE-BN.md).
- Owner-only report infographics: date-range revenue and invoice KPIs, Bangladesh-time daily sales trend, employee and payment-method comparisons, void/correction and **CSV export**; employees denied those APIs. **Revenue is not profit**; expense records and current product cost valuation do not establish historical COGS or full accounting.
- Staff default: create bill; view/reprint own today's bills; own today summary only. Other staff and owner reports denied by API. Optional owner-controlled today-store aggregate is **future**, not implemented.
- Audit, owner-only void, idempotency/retries, data isolation and minimal SaaS expiration/renewal enforced on server. **SaaS payment verification is NOT implemented; platform admins only manually extend subscription with audit.**
- Normal checkout remains the fastest fully-paid sale. **Optional** credit/advance, later collection, partial/deferred delivery, reservation and status tracking are implemented through migration 023 and have [verified production release evidence](docs/52-20261106-CUSTOMER-CREDIT-DELIVERY-PRODUCTION-RELEASE-BN.md). Ordinary purchases should not require the advanced workflow. A tracked memo is not eligible for ordinary full-refund processing until a separate financial and stock-reversal workflow is certified.
- Source includes owner-only expense categories, expenses, partial expense payments and reports, recorded full refunds and retail analytics. **Private product-media storage is active in the production Docker host bind mount from 2026-11-09**, with browser WebP conversion, server-side image validation, container-restart persistence and a synthetic nonempty R2 media restore verified. No real authenticated merchant image or joined live DB-metadata/media recovery has yet been certified. Expense and current stock valuation do not establish net profit.
- Tax calculation code/snapshots exist; activation is forced OFF in production. That module does not certify ordinary receipts as fiscal invoices.
- Ordinary merchant receipts only; specific VAT/NBR-certified invoices require separate legal/regulatory check.

## V1 intentionally NOT in
NO warehouse, product variants, purchase/AP, suppliers, shifts, payroll, multi-branch, online PSP, subscription auto-charge, offline sale, restaurant KOT, pharmacy, full general-ledger accounting, paid native printer adapter, or GitHub Actions/CI. Physical device scanning/printing and refund/cashflow edge cases still require separate acceptance; see the release report and F1–F9 guardrails.

## Tech choice
TypeScript strict; Vite + React frontend, Fastify Node API, PostgreSQL 18; one modular monolith, Docker Compose isolated local database. **Tested locally with Node 22.23.2** and npm lockfile. No microservices.

## Local / GitHub workflow

> **2026-11-08 owner override:** [GitHub-first agent branch/local-only testing](docs/GITHUB-FIRST-LOCAL-QA-AGENTS-20261108.md). New agent code edits default to remote GitHub task branches; tests run in a coordinated local checkout. Previous local-editing/backup-only process notes below are historical where contradictory. Non-force reconciled local verification and production release safety remain mandatory.
- Local project: /data/pos/ozzyl-billing-saas — wholly independent of NexoPOS sources.
- GitHub remote: **private code-backup only**. NO GitHub Actions, workflows, runners, GitHub CI/CD or automated deployments.
- Local Git is source of truth for work: task branch / optional git worktree from updated local main, local build/tests, independent review, local non-force merge main, then push ONLY main to GitHub as remote backup. **Owner granted standing production release authorization on 2026-11-05:** after successful release tests and fresh encrypted production R2 backup with independent restore, deploy qualified changes from main to the existing Docker/Cloudflare server without asking for a new approval; verify post-deploy health, signup and permissions. Stop and report if any safety gate fails. No GitHub Actions/automatic CI/CD.
- Do not edit/delete any sibling POS directories, NexoPOS code, data, secrets or backups.
- **Verified GitHub remote:** https://github.com/rahmatullahboss/ozzyl-billing-saas (PRIVATE, main pushed by gh CLI; GitHub Actions DISABLED via repository settings API).

## Read order
**বাংলায় শুরু:** [START-HERE-BN.md](START-HERE-BN.md). Then [50 Engineering guardrails](docs/50-ENGINEERING-GUARDRAILS-BN.md), [02 current architecture](docs/02-ARCHITECTURE-ADR.md), [03 current data model](docs/03-DATABASE-TENANCY.md), [52 initial credit release](docs/52-20261106-CUSTOMER-CREDIT-DELIVERY-PRODUCTION-RELEASE-BN.md), [58 refund/cost release](docs/58-20261106-SAFETY-PRODUCT-COST-PRODUCTION-RELEASE-BN.md), [59 latest production release](docs/59-20261106-FINANCE-UX-CATEGORY-PRODUCTION-RELEASE-BN.md), [57 competitor UX review & backlog](docs/57-20261106-POS-COMPETITOR-UX-GAP-REVIEW-BN.md), and the relevant feature contract. [49 historical review](docs/49-ARCHITECTURE-DATABASE-REVIEW-BN.md) is a historical baseline, not current code. Earlier planning docs remain historical where their scope/schema differs from current code and AGENTS.md.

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
- [PUBLIC SaaS deployment & encrypted R2 backup](docs/28-PUBLIC-SAAS-DEPLOYMENT-BN.md) — original public-release runbook; later authorized stock/expense/retail changes require their current integration/recovery instructions.
- [Reusable product catalog, shop logo and multi-paper invoice templates](docs/29-CATALOG-PRINT-DESIGN-BN.md).
- [Owner-only visual reports and daily sales trends](docs/31-REPORT-INFOGRAPHICS-BN.md).

- [Fastify finalization, VPS/Cloudflare hybrid options, QA schema grants preflight and production release runbook](docs/34-FASTIFY-FINALIZATION-BN.md) — current backend remains Fastify; Hono migration archived.
- [Public signup browser-smoke repair and private R2 backup cron reliability](docs/35-PUBLIC-SMOKE-BACKUP-CRON-BN.md) — read-only HTTPS smoke, verified restore, cron logging and remaining monitoring work.
- [Super Admin subscription dashboard, manual renewal history and backup watchdog](docs/36-PLATFORM-SUBSCRIPTION-OPS-BN.md) — server-side shop search/filter/pagination; deployment requires an explicitly approved verified admin account and notification destination.

## Launch gate
Two synthetic shops, each owner+employee, create a fully-paid bill -> print -> correct/void (owner only) -> owner reports -> cashier restricted summary; tenant/role adversarial tests, retry test, backup independently restored. NO release claims until actual evidence.
