# CP81 — Dealer Runtime + Platform Admin UI on POSNEXT 049 Schema

**Date:** 2026-11-10, Asia/Dhaka  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Integration branch:** `integration/cp81-dealer-runtime-on-posnext-20261110`  
**Exact fully tested code SHA (before this QA report commit):** `e11d76fbef840b9486cd9ac3fe3647defb04cc50`  
**Latest main merged for this test:** `dfff1f7d4f27639cd4515c31522d94d3e4434d82` — includes recent barcode-scanner and retail safety fixes.  
**Original CP80 candidate and Dealer source:** POSNEXT 035 historical SQL + 014 copied Dealer SQL = **049** immutable versions; Dealer original `task/dealer-cp79-migration-namespace-restore-rehearsal-20261110`.  
**Outcome:** **ISOLATED INTEGRATION QA PASS; PRODUCTION NO-GO.**

## Delivered code

1. `src/dealer/` brought onto the POSNEXT-based CP80 branch, including current CP63–78 independently guarded Dealer read service, admin API, evidence/finance review, commission *preview* and provider-risk *readiness*. No real bank/PSP authenticated settlement, earned Dealer commission, disbursement or merchant suspension writer is enabled.
2. `src/app.ts` mounts `registerDealerRoutes(app,{})` **literal default-OFF** alongside current POSNEXT retail catalog, supplier purchase/return, customer, cash-shift, barcode and billing modules. Cookies, Origin/CSRF protection, request limits, client headers and Fastify error handling remain under the ordinary application lifecycle. No environment variable alone can implicitly enable Dealer financial actions.
3. `web/platform-dealers/` and `web/PlatformOnlyApp.tsx` integrate Platform Admin subscription and Dealer admin navigation with an authenticated same-origin `/api/platform/dealer-capabilities` handshake. Until `adminReady` is returned as true by the server, the Admin UI shows an explicit approval-pending status, not private records or mutating forms.
4. `web/main.tsx` supports `/platform/dealers` for authenticated Platform Admin even when that Admin also belongs to a shop. A merchant OWNER/CASHIER role alone cannot create this server authority. UI session scope rotates on identify and upon user/shop role/Platform Admin permission change, or failed re-authentication.
5. Responsive `web/platform.css` and mobile tabs keep Subscription/Dealer navigation reachable at **360px**, where the desktop sidebar is intentionally hidden. This is navigation only, never security authorization.
6. Existing browser and native tests imported as isolated synthetic QA files (`tests/dealer-cp57..78`, `tests/dealer-a05-*`), extended CP81 page handshake test with explicit false capabilities. No real user PII, finance proof, payout or production login is used.

## Actual isolated PostgreSQL 18 and authenticated Fastify QA

New scripts:
- `scripts/cp81-combined-runtime-pg18-qa.mjs`: fresh labelled disposable PostgreSQL 18, random passwords, randomly assigned localhost-only port; strict exact code SHA, clean worktree, explicit `CP81_PG_QA_LOCAL_ONLY=YES` and `CP81_EXPECTED_SHA`, no CI/production/.env/remote targets; removes the container afterward. Replays both paths:
  - POSNEXT 039 **35/35 existing**, then 14 Dealer 040–053, repeat 49 skipped.
  - POSNEXT 031 **27 existing**, then 22 to combined 049.
  - pg_dump→pg_restore, original migration hashes, fresh-vs-upgraded PostgreSQL table/column, policy/trigger/grant and role/RLS parity. Direct upgrade of old standalone Dealer 032–045 history intentionally blocked.
- `scripts/cp81-dealer-http-check.mjs`: subprocess receives **only** the disposable loopback DB credentials; actual production-style `buildApp()` shows `/api/public/dealer-program` false, Platform Admin capability false, all writable/public-applicant/Finance endpoints 503. A **separate explicitly QA-only Fastify instance** with isolated read flags enabled checks against the actual restricted `ozzyl_app` PostgreSQL role, including authenticated Admin 200 vs ordinary 403/anonymous 401, two Dealer memberships and synthetic unique prospect leads in separate lists, forbidden `x-dealer-id` cross-selector, unrelated users, live membership/Platform Admin/session revocation.
- In the same fresh 49-migration database, the historically failing real `tests/stock.test.ts` POS retail E2E **PASS**. The CP80 failure (500 instead of 201 in a different local dev database) did not reproduce here. This does not prove the old local DB's root cause or certify it repaired.
- No source payment, collected SaaS receipt, Dealer commission, payout or external PSP verification was written by the runtime QA.

**Exact SHA `e11d76f` results:**

| Gate | Observed outcome |
|---|---|
| CP81 combined PostgreSQL 18 upgrade, RLS, parity, backup/restore, real stock E2E | **15/15 named PASS** |
| Additional real Fastify/PG18 Dealer authorization/tenant isolation/revocation inside above | **7/7 named PASS** |
| Dealer contracts + CP80 migration + new barcode tests (mock/pure plus default-OFF app) | **99/99 PASS**, 0 FAIL/SKIP |
| POS money/return/stock calculation pure suites | **100/100 PASS**, 0 FAIL/SKIP |
| Dealer Admin Chrome synthetic 360px, session isolation, retry and CP81 mobile capability handshake | **31/31 PASS** |
| TypeScript `npm run typecheck` | **PASS** |
| Vite frontend + bundled Fastify API build | **PASS**; nonfatal existing chunk warnings |
| Disposable PostgreSQL QA container | **REMOVED**; no production DB accessed |
| Repo main merge, production migration, environment flag changes, payment provider authentication | **NONE** |

The **QA-only read flags** are not included in the production `buildApp` configuration. They exist solely for the synthetic isolated role/session/tenant test, and no POST earning/payout path was activated or tested as payable.

## Remaining release blockers / CP82 handoff

1. CP81 wires **Dealer backend and Admin UI only**. Standalone Dealer public website, legally approved application intake and dealer portal entry flow have not been brought into this POSNEXT main-based runtime; their old isolated components remain in their source branch. More importantly, none may be publicly enabled without verified legal/privacy, consent, contact, abuse-limit and per-principal authority approval.
2. The positive Fastify authorization test uses synthetic Dealer lead records; no actual customer PII. Comprehensive cross-Shop/Dealer live-like audit and CP63–78 independently-approved write flows remain release UAT, not proven by this default-OFF run.
3. CP80/CP81 forward-only 040–053 versions remain provisional until the owner/A00 verifies the *latest* source migrations and production ledger. The tested latest main `dfff1f7...` still has POSNEXT manifest ending 039; no production database was queried for current applied history.
4. No authenticated Bank Transfer/bKash Merchant provider settlement API or official signed data, independently adopted refund policy, earned 50% Dealer payable ledger/reversals, tax rounding, independent settlement review or payout authorization. CP73 gross/net calculation is provisional and **not an earned liability**.
5. No masked production-backup, encrypted offsite/private object restore or actual physical/hardware merchant UAT; no live credentials; no production deploy. A final exact-SHA combined RI02/RI03 + POSNEXT release review, current main merge, rollback rehearsal and owner GO are still required.
6. Before any release, A00 must evaluate the existing POSNEXT barcode scanner/hardware requirement and not misstate software browser tests as real printer/scanner acceptance.

**Recommended CP82:** selectively integrate paused public Dealer information and verified dealer-portal route entry into the latest POSNEXT React router (without enabling application intake or payment), then run both authenticated browser and privacy/tenant-isolation regression. Alternatively prioritize coordinated POSNEXT/RI02/RI03 merge and audited production-copy restore if release readiness is the immediate goal.

**Conclusion:** CP81 Dealer Fastify registration and Platform Admin UI are staged in the POSNEXT-based app. Real disposable PostgreSQL, actual Fastify authentication/scope, stock E2E, synthetic browser suite, native tests and build PASS at `e11d76f`. **ALL features remain default-OFF, production NO-GO.**
