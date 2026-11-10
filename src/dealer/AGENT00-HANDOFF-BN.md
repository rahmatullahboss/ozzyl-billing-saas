# Agent 03 → Agent 00 — Dealer Backend Integration Handoff

**Repo:** rahmatullahboss/ozzyl-billing-saas  
**A03 base:** abea34ead22e6f3875ad4194683e9384034ded17  
**Observed remote main:** 77afa406c86feb79fb9aa819843761aaab3ce183, manifest through 027.  
**Status:** GitHub-source candidate only; no A07 independent review, SQL apply, main merge or deploy.

## Owned files

- dealer-schema.ts — strictly validated Zod inputs, consent version and optional marketing, canonical phone and body hash, cursor bounds.
- dealer-auth.ts — existing verified cookie identity, separate dealer membership, selected active dealer context, transactional session/dealer/platform revocation check.
- dealer-repository.ts — global dealer control-plane SQL, persisted application and lead receipts, idempotency keys, audit, narrowly projected shop/lead reads.
- dealer-service.ts — platform CRUD/approval/suspension, private contract/territory grants, historical attribution transfer with expected prior owner, dealer lead management. Money stays disabled.
- dealer-routes.ts — frozen public/dealer/platform endpoints with 202 persistence acknowledgment and rate limits, safe errors.
- AGENT00-SQL-PROPOSAL.sql — **unnumbered, unapplied forward-only DDL proposal**.
- Dedicated A03 contract and idempotency tests in tests/.

## A00 exclusive route patch

After reviewing and applying an A00-owned migration on a disposable test DB and passing A07 source/security QA, import registerDealerRoutes from ./dealer/dealer-routes.js in src/app.ts and call it **after** Fastify cookie, rate-limit, CSRF origin/header hook and shared error handler, and before the SPA catch-all.

Use fail-closed options initially:

    registerDealerRoutes(app,{
      publicEnabled:false,
      applicationEnabled:false,
      portalEnabled:false,
      adminEnabled:false,
      signedContractsEnabled:false
    });

When legal/retention approval and live DB/abuse tests are complete, A00 may inject a fingerprintSecret at runtime from a protected secret source (min 32 characters), together with an approved applicationRetentionDays 1..365. NEVER commit or paste the secret. A00 alone owns src/app.ts, existing auth, web/main.tsx, migration manifest and numbered SQL/recovery manifest. Do not register these routes against an absent SQL schema: platform admin requests would otherwise hit missing tables.

## Exact frozen API endpoints

Public: GET /api/public/dealer-program, POST /api/public/dealer-applications.

Dealer: GET /api/dealer/me, GET /api/dealer/territories, GET /api/dealer/shops, GET /api/dealer/leads, POST /api/dealer/leads, GET /api/dealer/commissions (UNAVAILABLE), GET /api/dealer/payouts (UNAVAILABLE).

Admin: GET/POST /api/platform/dealers; GET /api/platform/dealers/:dealerId; POST /api/platform/dealers/:dealerId/approve; POST /api/platform/dealers/:dealerId/suspend; GET/POST /api/platform/dealers/:dealerId/contracts (PRIVATE negotiated fee); POST /api/platform/dealers/:dealerId/territory-grants; GET /api/platform/dealer-applications; POST /api/platform/dealer-applications/:applicationId/decision; POST /api/platform/shop-attributions/transfer; GET /api/platform/dealer-analytics (collection metrics unavailable).

NO payout approval route, no commission producer/ledger and no subscription receipt authority.

## Proposed SQL review

A03 proposal creates: dealers, dealer_memberships, dealer_applications, dealer_application_receipts, dealer_territories, dealer_contracts, dealer_territory_grants, dealer_leads, dealer_lead_requests, dealer_shop_attributions, dealer_events and dealer_command_requests. Uses btree_gist exclusion, effective dates, explicit non-owner app-role grants, composite dealer/shop FKs, immutable audit and per-request receipts. No shop-RLS assumption for GLOBAL control-plane records, no merchant checkout/payment reads.

A00 **must assign migration number after fresh latest main and ledger check**; do not automatically reserve 028. Review syntax, grants, indexes, concurrency and exclusion triggers against real PostgreSQL 18. Test create/upgrade/rerun, role NOSUPERUSER/NOBYPASSRLS, two dealers/two shops, unauthorized merchant roles, cross-scope reads, session revocation, idempotency, conflicting territory grants and transfer races in disposable fresh and restored-copy DBs. Verify schema and complete recovery manifests.

## Security-hardening follow-up (separate GitHub branch)

**Follow-up branch:** `task/dealer-program-v1-a03-security-hardening-20261108`. This work is NOT in the original A03 SHA, A00 integration candidate, `main` or production. Re-review its final exact HEAD before any selective import.

- **B01 mitigation:** `adminEnabled?:boolean` was added to `DealerFlags`. Both `adminRead` and `adminWrite` deny with `503 DEALER_NOT_AVAILABLE` unless `adminEnabled===true`. The existing platform-admin identity and commit-time transaction authorization are still required when explicitly enabled. Never infer adminEnabled from public, application or portal flags. A00 must keep it OFF until independent PostgreSQL, RBAC, legal and release gates PASS.
- **B02 fail-closed mitigation:** the shop-attribution transfer service rejects all calls; no unverified geography-to-territory assertion is accepted. A verified canonical shop geography authority and a separately reviewed implementation are necessary before reintroducing transfers. No bypass flag was added.
- **B03 fail-closed mitigation:** dealer lead PII creation rejects all calls; arbitrary client-supplied `consentRef` no longer reaches persistence. A server-issued, validated consent receipt, subject binding and lifecycle controls are prerequisites for reimplementation. Existing read-only dealer leads remain gated by portalEnabled.
- **B04 remains OPEN:** approved deletion/purge runbook and evidence, tested process-wide rate limiting/trusted ingress, legal privacy notice, retention and backup policy are still missing. Public applications stay OFF. These changes do not certify a lawful public intake.
- Added `tests/dealer-a03-security-gates.test.ts` with service-level default-OFF regression assertions. Native test execution / actual Fastify HTTP injection / PostgreSQL remain **SKIP** until run in a complete isolated checkout; source checks alone are not production proof.
- A07 must independently review exact final SHA. A00 must NOT register routes against uninstalled schema or turn on admin/portal/application features without the original approval gates.

## Remaining gates and security limitations

1. **No executed npm tests, typecheck, build, browser or PostgreSQL integration in A03 GitHub-only review**; source assertions are not native test PASS.
2. A07 independent acceptance of A03 exact SHA, after isolated runtime security and DB checks.
3. Owner/counsel-approved published Privacy Policy and contract/terms, actual legal entity/contact, processor inventory, category-specific PII retention and application/receipt purge process (including backups). Application stays OFF without them.
4. Existing Fastify rate limit is process-local unless A00 explicitly changes it. Reverify trusted ingress, non-spoofable IP, anti-abuse controls, no PII log leakage, and reject unwanted fields.
5. Shop rows lack canonical geographic territory codes; an active territory grant is required to attribute, but actual shop geography must be independently verified before activating a transfer. No invented territory or exclusivity.
6. Creating a SIGNED contract is still OFF until original signed evidence and legal authority are established. Individual membership revocation/reinstatement beyond a dealer-wide suspension needs an A00-approved new interface before adding endpoints.
7. Merchant POS transactions and manual shop subscription extensions are NOT independent verified SaaS subscription collections. No dealer earnings, commission or payout posting.
8. Main merge/release is A00-exclusive and needs a tested integration SHA, fresh encrypted R2 DB+media backup and independently restored validation. A03 never deploys.

## Evidence

This branch contains source and synthetic test fixtures only. Mark skipped npm, PG, RLS, browser and deployment work as SKIP, never PASS. A00 and A07 should validate exact final SHA and changed paths, recheck recent main and policy sources before any integration.


## Agent 03 latest source-hardening handoff — 2026-11-08

**These changes are task-branch-only, not A00 candidate, `main` or production. A07/Master Reviewer has NOT reviewed this final SHA.**

**B01: platform-admin default-OFF and HTTP gate.** `dealer-routes.ts` has `adminGate` before payload parsing on all 12 Admin GET/POST routes. The gate requires `adminEnabled===true` plus `requirePlatformAdmin(request)`; existing `adminRead`, `adminWrite` and `requirePlatformAdminTx` remain. Public/portal flags cannot turn Admin on. A new Fastify injection suite declares 12-route default-disabled, unauthenticated, forged merchant, and transactional revocation tests; NOT executed here. No auth or shared app file changed.

**B02/B03: FAIL-CLOSED.** `dealerService.transfer` and `dealerService.createLead` remain disabled, and their HTTP prehandlers now reject before untrusted payload parsing. `shops` has no independently verified canonical geography-to-territory mapping; free-text area/receipt address and a valid dealer grant do not establish shop location. Client-provided `consentRef` has no server-issued, subject/dealer/purpose/time-bound authority. Negative tests for cross-region, forged shop, concurrent transfer, forged/expired/foreign/replayed consent are defined but not executed. Do not activate these routes.

**B04: privacy + retention PARTIAL, approval BLOCKED.** `dealerIntakeReady` now needs ALL of `applicationEnabled`, `privacyLegalApproved`, `abuseControlsVerified`, approved matching consent version, 1–365 retention days and an HMAC secret of at least 32 chars. `getProgram` reflects effective readiness; HTTP and service fail closed. These booleans are configuration claims and NOT actual legal or security evidence. `listApplications` hides expired records from normal Admin responses. New `dealer-privacy.ts` provides operator-only, non-PII count preview and 1–100 bounded expired `PENDING/REJECTED` application purge with SQL SKIP LOCKED and receipt FK cascade; it is NOT an API route, scheduler or automatic action. `ozzyl_app` has no DELETE grant. A separately verified approved retention policy/approval reference and authorized privileged operator transaction are required before invocation. `APPROVED` cases, legal holds, immutable audit, expired request-key replay, backup deletion/retention and full restore remain unresolved. **Never execute this purge in production from this unapproved source alone.**

**B04 abuse/proxy: A00-owned blocker.** Existing `src/app.ts` uses `@fastify/rate-limit` with `global:false` and (under `TRUST_CLOUDFLARE_TUNNEL`) accepts `cf-connecting-ip`. A00 must prove direct ingress blocked, header non-spoofable, cross-instance rate-limit, body/log PII redaction, verified real privacy/contact/processor information and documented retention. Until independently certified, keep public application intake OFF.

**B05 PostgreSQL 18 permission risk: A00-owned blocker.** Original `dealer-auth.ts` locks `sessions/users` and `platform_admins` via `FOR SHARE`; `getSignedContract` locks `dealer_contracts`. Canonical grants include SELECT-only for `platform_admins` and SELECT/INSERT but no UPDATE for `dealer_contracts`, sessions SELECT/INSERT/DELETE but no UPDATE. PostgreSQL locking permissions under non-owner `ozzyl_app` are unverified, potential `42501`. **Do not grant broad UPDATE on admin/session/contract records** as a workaround. A00 must design/rehearse an appropriate least-privilege transactional authorization/revocation strategy and append-only migration. A03 added `tests/dealer-a03-disposable-pg.test.ts` (opt-in localhost PG role, NOSUPERUSER/NOBYPASSRLS, table grants and locking probe); it is SKIP until A00 provisions approved disposable PG18 schema and creds.

**Tests/evidence:** GitHub source-pattern scanner 32/32 matching narrow patterns. This is NOT Node/Fastify/PG/TypeScript PASS. `npm run typecheck`, `npx tsx --test tests/dealer-a03-{security-gates,route-injection,privacy-purge,disposable-pg}.test.ts`, `npm run build`, real PG18/two-tenant/RLS/concurrency/migration/restore/browser ALL SKIP (no complete isolated repo/dependencies or PG). Dependencies cannot be downloaded in the current isolated runtime; npm registry DNS unavailable. Code remains NO-GO.

**A00 import sequencing:** independent SHA-specific QA -> resolve B05 role/lock authority and privacy/legal gates -> A00-only numbered forward SQL + `src/app.ts` route wiring -> executable local DB/role/two-dealer/two-shop/race/typecheck/Fastify/build/browser -> restored-copy backup/recovery gate -> only then assess release. Pass all flags false initially, including `adminEnabled:false`, `privacyLegalApproved:false`, `abuseControlsVerified:false`. No commission/payout posting or private fee leakage.
