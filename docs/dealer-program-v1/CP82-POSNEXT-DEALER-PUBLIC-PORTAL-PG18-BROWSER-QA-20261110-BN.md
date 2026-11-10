# CP82 — POSNEXT Dealer Public Pages and Server-Verified Portal Entry

**Date:** 10 November 2026, Asia/Dhaka  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Integration branch:** `integration/cp82-dealer-public-portal-on-posnext-20261110`  
**Fully tested code SHA (before QA documentation):** `c9c1baef8f944da90498a61990ce8ff1d6ad0013`  
**Latest merged `main`:** `67e2c54fdd220a6ae2db4358da57bc76821010f0` (includes barcode scanner and the newest label-print regression improvements)  
**Release verdict: INTEGRATION QA PASS, PRODUCTION NO-GO.**

## Scope completed

CP81 added the default-OFF authenticated Dealer Fastify routes and Platform Admin dashboard on the 49-migration combined POSNEXT schema. CP82 adds public *information* routes, a Dealer login guide and a server-verified Dealer portal boundary to **the same** modern POSNEXT React entrypoint without restoring the old Dealer branch's incompatible POS or migration tree.

- `web/dealer-route-contract.ts`: explicit, narrowly allowed path classifier. Public information routes: `/dealers`, `/dealers/apply`, `/dealers/terms`, `/about`, `/security`, `/contact`, `/privacy`, `/terms`, `/refund-policy`. Dealer login is `/dealer/login`; signed-in private entry starts at `/dealer`. Classifier rejects ambiguous percent-encoded paths, `../`, query fragments in pathname and external URLs. POS routes `/app/billing`, `/app/shifts`, `/platform/dealers`, cashier navigation and the new barcode event listener are unaffected.
- `web/DealerPublicRoutes.tsx` + `DealerPublicEntry.tsx`: lazy-loaded public information pages and existing informational branding components. The consent form is **imported but never rendered** because `DEALER_APPLICATION_ENABLED=false`, `DEALER_LEGAL_PUBLISHED=false`, `DEALER_CONTACT_VERIFIED=false`. The paused application page has **zero input fields and zero POST requests**; unpublished legal/privacy/refund pages present an explicit pending notice and `noindex,nofollow`.
- `web/dealer-portal/DealerDashboard.tsx`, `DealerPortalEntry.tsx`, `dealer-portal-api.ts`, CSS: `/dealer/login` sends users to the *existing* Ozzyl login without creating a second password/session system. `/dealer` reads `/api/dealer/me` **only with a logged-in session**, checks exact user identity and server-validated active Dealer membership before any private dashboard mounts. Owner/Cashier/Platform Admin identities **alone** never imply Dealer authority, and `/api/dealer/me` remains 503 while CP81 flags are OFF.
- `web/main.tsx`: integrates lazy public and portal entry after existing auth token / staff reactivation handling. Session-scoped key `platformScope` already rotates on login, changed role/grants, revoked session and failed auth. Preserves latest POSNEXT billing, barcode scanning, cash shifts and physical return screens.
- `web/LandingPage.tsx`: real merchant landing navigation, mobile-visible hero action and footer link to Dealer information. Corrected a previously stale public FAQ: optional **piece-based stock**, barcode scanning and **Code128/QR labels** exist; physical scanner/printer are not mandatory; automatic bank/payment verification remains unavailable. Public branding continues to be **Ozzyl Billing** without outward 'SaaS'.

## Actual checks at exact tested SHA

| Gate | Result |
|---|---|
| CP82 route/public/portal + Dealer CP57–78 + CP80 manifest + barcode and label source/native tests | **133/133 PASS, 0 FAIL, 0 SKIP** |
| POS money, tracked stock, returns and supplier allocation tests | **100/100 PASS, 0 FAIL, 0 SKIP** |
| CP82 original synthetic-only Chrome public/portal at 360px | **7/7 PASS** |
| CP82 **actual built POSNEXT React app** with mocked local API at 5188 | **6/6 PASS** |
| Full Dealer Admin synthetic Chrome session and Finance panels, including CP81 | **31/31 PASS** |
| Isolated real PostgreSQL 18 combined 039→053 / 031→053, restore, RLS and stock API E2E | **15/15 named PASS** |
| Real Fastify/PG18 two-Dealer session authority, Admin permission and revocation checks (within above) | **7/7 named PASS** |
| TypeScript `npm run typecheck`, Vite web and bundled Fastify API build | **PASS** |
| Disposable labelled QA PostgreSQL container after run | **REMOVED** |

All browser tests are local-only and use synthetic/mocked server responses. Specifically, the `cp82-real-app-browser.spec.ts` suite runs the **built, current POSNEXT React entrypoint**, not just a component fixture, intercepting only local `/api/*` calls. It confirms the top-level homepage Dealer link, public Dealer information at 360px, legal/application suppression, existing Dealer login guide, no private query for unauthenticated users and a synthetic merchant session denied by a 503 `/api/dealer/me`. The separate synthetic fixture asserts no external PII submission, noindex policies and mobile no-horizontal-overflow.

The **real PostgreSQL 18** tests use the previously reviewed CP81 harness against the **current CP82 exact code SHA**, including a fresh disposable container, random loopback port and credentials, app-role grants, combined 49 migrations, genuine `pg_dump → pg_restore` and actual authenticated Fastify injection. Old Dealer-only migration 032–045 remains blocked instead of being silently mapped onto POSNEXT.

## Risk boundaries

1. **Do NOT enable dealer applications in production.** Application consent/version, independently approved privacy/retention policy, verified public contact and real abuse protection have not yet been approved. The imported `DealerApplyPage` is inert behind literal false gates.
2. **Do NOT publish drafts as legal terms.** Terms/privacy/refund information pages are deliberately paused and noindexed. The public Dealer information page is a *program description only*, not an offer/contract or proof of commission.
3. **Dealer portal read flag OFF** in normal `buildApp`; no real dealer sees private data until a separate reviewed release. CP81's QA-only positive membership test is not a production authorization grant.
4. **Dealer financial flows OFF:** No authenticated bank or bKash Merchant settlement source, no earned 50% payable/reversal, no payout authority, no automatic bank-to-shop payment mapping or merchant suspension; all preview/readiness numbers remain provisional.
5. **Production GO still blocked:** real approved provider documentation/credentials, legal/privacy approval, masked production-backup/R2 restore, cumulative positive Dealer/Shop UAT, final migration ledger reconciliation, actual printer/scanner acceptance and owner change authorization.
6. No merge to `main`, production migration, live web deployment, paid transaction or provider API call occurred as part of CP82. This report certifies **isolated software integration QA only**.

## Next safe continuation (CP83)

Review the combined latest-main **full software release candidate** for the currently separate RI02/RI03 and POSNEXT branches. Reconcile any post-039 migration numbering before requesting a release GO; use a sanitized production-like restore with explicit payment/Shop/Dealer privacy tests. If the immediate goal is Dealer access, perform an independently approved read-only Dealer-portal authorization UAT first, keeping public application/legal/Finance actions OFF until approved.

**Conclusion:** CP82 public Dealer information and verified portal entry are integrated into POSNEXT. Exact-SHA native tests, real built React Browser tests, synthetic safety tests, Fastify/PG18, combined migrations and restore tests PASS. **Production remains NO-GO.**
