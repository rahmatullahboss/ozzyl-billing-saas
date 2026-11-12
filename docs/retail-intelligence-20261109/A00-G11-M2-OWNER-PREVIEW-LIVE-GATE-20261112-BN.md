# A00 — G11-M2 Owner Draft & Aggregate Preview Activation, 2026-11-12

## Candidate source and scope

- Base main before this work: `96d5f483f79e21b7a19f4c32a0f13e192213d693`.
- Code-tested task SHA: `7feebed55538e802400858731ad6138dca4253b4`.
- Existing Fastify + React/Vite + Capacitor source reused. No second backend, shop catalog, checkout or marketing engine.
- `src/app.ts` registers the previously reviewed **POST-only**, OWNER/CSRF-verified `/api/shops/:shopId/g11/campaigns/preview`. It performs one shop-scoped RI-03 READ ONLY/REPEATABLE READ query.
- Customer Management already mounts the existing SMS/EMAIL Owner Consent Panel. Below the existing Customer Intelligence Panel, it now exposes a **collapsed, Owner-only** G11 draft. It fetches catalog products from the existing shop API only **after the Owner opens** the panel, not during ordinary Billing/navigation. The UI uses the existing Agent 09 draft component and API transport.
- **No Send/Approve/Export/Provider button**, no POST of contact IDs, no campaign persistence, no new SQL, no coupon checkout integration, no cashier access, no automatic opt-in.
- Since direct customer verified self-service consent is not installed, G11 preview returns **eligibleCount=0, suppressedCount=selectedCount, sendingEnabled=false, activationAllowed=false, killSwitchEngaged=true**, even if an Owner recorded some consent.

## Exact-source QA

- Disposable PostgreSQL 18: migration apply/replay **60/60 PASS**; two-shop marketing/consent, data-integrity, archived buyer, OWNER/CASHIER and cross-shop tests PASS.
- Full native suite: **602 total, 566 PASS, 0 FAIL, 36 SKIP**.
- `npm run typecheck`, `npm run build`, `npm run test:ops` (**18/18 PASS**).
- Real Fastify registration test: POST without a session 401; GET export 404. Focused G11 routing tests **8/8 PASS**.
- Chromium isolated batch 6: **2/2 PASS**, including real synthetic customer invoice, Owner open/collapse, Bangla safe draft, server aggregate preview, zero eligible, no contact send and responsive 390px.
- Disposable post-064 encrypted PostgreSQL dump restore PASS, temporary Docker container removed. **No production data mutation during QA.**

## Release condition

A previous AUTH064 production-copy restore preflight is bound to an earlier absolute worktree for safety, and exits HOLD in this task's isolated worktree. This is **not** a DB restore failure. Before actual runtime rollout, rerun the production host's fresh encrypted R2 PostgreSQL + paired private media backup, **independently restore both**, preserve all Compose private-media and cash-refund overrides, and run live read-only health/owner/Google/cron smoke. Do not run a new migration; manifest remains 60.

No sending approval is implied. The real Google account sign-in and external Cloudflare challenge are separate UAT; coupon posting, WhatsApp/SMS gateways and verified customer STOP remain BLOCKED/OUT OF SCOPE.
