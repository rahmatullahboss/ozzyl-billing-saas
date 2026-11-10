# RI-07 — Marketing Consent Core, Implementation-Only Handoff

**তারিখ:** ১০ নভেম্বর ২০২৬ (Asia/Dhaka)  
**অবস্থা:** `CONSENT_CORE_IMPLEMENTED_AWAITING_A00_SCHEMA_AND_REVIEW`  
**Owner:** RI-07 implementation agent; পরবর্তী review, bug fixing, schema, QA, integration, release **শুধু A00**।

## ১. Frozen source, branch ও isolation
- Repository: `rahmatullahboss/ozzyl-billing-saas`
- Exact frozen base: `ec30244a69794fbedfccc373ecf3734fb3487159`
- Frozen branch: `freeze/a00-ri02-ri03-latest-main-20261110`; comparison against base **identical (0 ahead/0 behind)**।
- Feature branch: `task/ri07-marketing-consent-core-20261110`
- শেষ developer-tested implementation SHA (handoff doc যোগ করার আগের): `d685bea9bf4fa42aa284e9f387ffb8266f11b127`। Handoff document commit-পরবর্তী final branch SHA GitHub branch head/agent response-এ দেখুন; self-referential SHA এই commit body-তে রাখা যায় না।
- No `sql/**`, `src/app.ts`, `src/customer-routes.ts`, `web/main.tsx`, `web/CustomerManagement.tsx`, financial module, main merge, production, deployment, provider connection, CI, PR or outbound campaign touched.
- Base-to-implementation comparison: **11 added RI-07-owned files**, 0 deleted/modified existing files. Handoff doc 12তম নতুন ফাইল।

## ২. Files / exports / behavior
1. `shared/marketing-consent-contract.ts`: typed `MarketingScope`, `MarketingConsentEvent`, `MarketingConsentTimeline`, `MarketingConsentCommand`, `MarketingConsentView`, channels SMS/EMAIL, purposes PROMOTIONAL_OFFERS/LOYALTY_OFFERS, `MARKETING_NOTICE_VERSION`, `marketingNotice()`, `assertMarketingScope()`; codes OPT_IN/REVOKE/UNSUBSCRIBE. Server-fixed notice text; client cannot submit arbitrary notice text.
2. `shared/marketing-consent-policy.ts`: `evaluateMarketingConsent()` and `isMarketingConsentEligible()`. Defaults UNKNOWN→OFF. Requires complete **ordered, untampered, 1-based per-scope** immutable events; source/actor/notice/date/sequence/idempotency provenance; revoked/unsubscribed/archived/corrupt history→OFF.
3. `src/marketing-consent-core.ts`: injected `MarketingConsentRepository`, `MarketingConsentTransaction`; `readMarketingConsent()`, `commandMarketingConsent()`. Mandatory affirmative=true, notice version, and expectedRevision (including null first grant) for OPT_IN. Revocation/unsubscribe serialized; replay fingerprint and event receipt checked; CAS blocks stale grant after withdrawal; write read-back integrity check. Database, sender and fake production store deliberately absent.
4. `src/marketing-consent-routes.ts`: **unregistered** `registerMarketingConsentRoutes(app,deps)`; inject trusted principal, CSRF guard, repository. GET returns per-purpose SMS and EMAIL status; POST accepts strict typed action. Unauthenticated 401, non-member/wrong-shop 403, invalid 422; **response has no phone, email, customer name or verification token**.
5. `web/MarketingConsentPanel.tsx`, `.css`: independent Bangla Owner panel; two unchecked affirmative checkboxes, separate channel status/revoke, purpose selection, notice version/source, refresh, loading/error, responsive 390px CSS. Injected `MarketingConsentTransport`. No promotional send button; no customer contact list.
6. `tests/ri07-fixture.ts`, `ri07-consent-core.test.ts`, `ri07-consent-routes.test.ts`: **test-only** serialized in-memory fixture, never imported by production runtime; focused developer verification.
7. `browser-tests/ri07-harness.html`, `ri07-consent-panel.spec.ts`: isolated real React/Vite browser harness and 390px Playwright viewport test. Stub transport sends no SMS/Email; no production route activation.

## ৩. A00 PostgreSQL 18 migration input contract — NO NUMBER RESERVED
- A00 alone allocates an audited forward-only migration number **after resolving canonical 039 versus CP70/71 alternate 039/040**; do not edit/reorder old SQL. No consent relation exists in this branch.
- Proposed append-only `marketing_consent_events`: UUID event_id, shop_id UUID, customer_id UUID, channel, purpose, decision, strictly increasing positive BIGINT **per scope** revision, command_id UUID, request_fingerprint SHA-256 hex, server-recorded timestamptz recorded_at, actor_kind, actor_id, source, notice_version, exact notice_text, verification evidence opaque reference (no raw OTP/token/contact).
- Required constraints: customer composite tenant FK `(shop_id,customer_id) -> customers(shop_id,id)`; unique `(shop_id,customer_id,channel,purpose,revision)`; unique `(shop_id,customer_id,channel,purpose,command_id)`; domain CHECKs; immutable INSERT-only event rows; UPDATE/DELETE denied. No backfill or synthetic opt-in from old customer phones, invoices or CSV.
- Use `FORCE ROW LEVEL SECURITY`, explicit shop_id predicates and non-owner NOSUPERUSER NOBYPASSRLS runtime DB role. Set tenant with transaction-local `set_config('app.shop_id', ..., true)`, not session SET. Verify composite FK and two-shop forced RLS with least privilege. If separate receipt/scope lock table is needed, give it identical tenant protection and transaction lifetime.
- Adapter must implement `withScopeTransaction` atomically, **read and re-check active OWNER membership or direct customer verification inside the same transaction**, lock customer/scope in canonical order, inspect receipt and full timeline, append event + idempotency receipt in one commit, read back own write. Database assigns revision and recordedAt. Concurrent same-key replay returns existing event; reused key with different fingerprint is conflict. Revocation lock must serialize with opt-in; old expectedRevision cannot resurrect consent. Failed app transaction must roll back **both** event and receipt. Never return partial/truncated history as `complete:true`.
- `VERIFIED_CUSTOMER` provenance must come from a separate vetted direct, affirmative, customer-identity mechanism. Store only an opaque evidence ref. `UNSUBSCRIBE` requires verified customer, unlike Owner-recorded REVOKE. A00 must build and verify the real identity proof, CSRF/session rules, unsubscribe path, rate limits, DND/compliance rules before allowing sends.
- Event integrity must be re-established for any future optimized latest-status materialization. No `eligible=true` from customer phone, mutable boolean flag, unknown/incomplete history or off-tenant record.
- Customer archive/re-activation consent reset policy must be decided explicitly at integration and retested; current evaluator always blocks while `customerActive=false`.

## ৪. Developer QA — honest PASS/FAIL/SKIP
**Isolated local QA files:** `/data/pos/ozzyl-billing-ri07-temp-qa-20261110` (test-only copies, no original worktree edits). Dependencies/toolchain re-used read-only from A00 local node_modules; synthetic data only.

- Node focused tests (last code SHA `d685bea9...`): **14 PASS / 0 FAIL / 0 SKIP**. Command: `env NODE_PATH=/data/pos/ozzyl-billing-a00-ri-main-sync-20261110/node_modules node --import /data/pos/ozzyl-billing-a00-ri-main-sync-20261110/node_modules/tsx/dist/loader.mjs --test tests/ri07-consent-core.test.ts tests/ri07-consent-routes.test.ts`.
- Isolated TypeScript strict typecheck of **all new .ts/.tsx code**: **PASS**. Command: `node /data/pos/ozzyl-billing-a00-ri-main-sync-20261110/node_modules/typescript/bin/tsc --project tsconfig.json` (QA-only paths config; no project source changed).
- Standalone Vite production-mode bundle of RI07 component/harness: **PASS, 30 modules transformed**. Command: `node /data/pos/ozzyl-billing-a00-ri-main-sync-20261110/node_modules/vite/bin/vite.js build --config vite.qa.config.mjs`. This is **NOT** whole-app `npm run build`.
- Browser 390px Playwright: **0 PASS, 1 environment FAIL / cannot launch**; Chromium headless shell revision 1248 executable missing at `/home/user/.cache/ms-playwright/chromium_headless_shell-1248/...`. Functional browser assertion did **not** execute; do not report UI browser PASS. Spec is ready for A00 to run with installed matching browser.
- PostgreSQL 18 real event table, RLS/race, migration/replay/recovery: **SKIP (no migration/schema by ownership policy)**.
- Full integrated app typecheck/build, regression, live endpoint / production UAT: **SKIP (A00 owns integration)**.
- No outbound SMS/email tested by absence of sender module; real provider test not applicable.

## ৫. A00 integration and review order
1. Reconcile SQL number conflicts, allocate a fresh unique forward migration slot; implement composite FK, FORCE RLS, unique event receipts and canonical per-scope locking.
2. Write real `MarketingConsentRepository` adapter and cross-shop DB tests including independent connections, revoke-before/after concurrent opt-in, duplicate command replay, archival, owner membership revocation, idempotency hash conflicts and audit tampering.
3. Inject trusted `currentPrincipal` + `assertMutationCsrf` into `registerMarketingConsentRoutes`; register in `src/app.ts` only after schema is present and locally verified. Do not permit customer identity through body payload.
4. Supply `MarketingConsentTransport`, embed `MarketingConsentPanel` in Owner Customer Management after A00 review. Keep Owner-only information and no unredacted contact export.
5. Install/locate approved Playwright Chromium locally and verify 390/1024/1440px, keyboard, real auth and no external sends; run full project build/QA, disposable PostgreSQL 18 tenant/RLS tests, encrypted production-copy restore, compliance/Bangladesh DND unsubscribe review, then A00 release decision.
6. **No sender activation** in RI-07; any SMS/email gateway/promotion/broadcast requires an independent owner request and A00 release gates.

**Final status:** `CONSENT_CORE_IMPLEMENTED_AWAITING_A00_SCHEMA_AND_REVIEW`. This code-only branch is not a live marketing feature and cannot establish legal consent compliance by itself.
