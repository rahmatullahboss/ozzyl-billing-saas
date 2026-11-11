# Consent 054/059 — PostgreSQL Role / Tenant / Owner Actor Forgery Review
Date: 2026-11-11 (Asia/Dhaka)  
Owner lane: Marketing Consent A00 / G11, independent review only  
**Verdict: HIGH-PRIORITY RELEASE HOLD, NOT A PROVEN PUBLIC HTTP ATTACK**

## Source / setup
- Canonical Consent 054 + candidate 059 runtime source: `task/a00-g11-cp86-consent-059-20261111@9b39c4079b65098f6794e746cf92b9636ac03636` (original untouched).
- Independent review branch, final adversarial QA source: `review/g11-consent059-actor-forgery-20261111@465000ec49d7c4908733c6cafde6cc608b27c668`.
- Reproduction: `flock -w 30 /data/pos/.pos-next-pg18-heavy-qa.lock env -u CI -u GITHUB_ACTIONS -u NODE_ENV G11_CONSENT_REDTEAM_LOCAL=YES G11_EXPECTED_SHA=465000ec49d7c4908733c6cafde6cc608b27c668 node --import tsx scripts/g11-consent059-actor-binding-docker-qa.mjs`.
- The wrapper starts PostgreSQL 18 as a randomly named **disposable loopback-only Docker** container, creates synthetic shop/Owner/customer data, runs the canonical 55 migrations and 059 authority tests, and cleans all test containers. No production credentials, data, customer communication, app deployments or cloud resources used.

## Reproduced SQL-role privilege bypass

**Ordinary `ozzyl_app` SQL role** was able to insert an `OPT_IN` event with `actor_kind='SHOP_OWNER'` and `actor_id=<existing active Owner UUID>` **without an authenticated Owner session**.

- **Same shop:** synthetic `ozzyl_app` connection set `SET LOCAL app.shop_id=<shop1>` and claimed shop1's valid Owner UUID; direct consent INSERT accepted.
- **Cross-shop:** the *same SQL credential* set `SET LOCAL app.shop_id=<shop2>`, supplied shop2's Owner UUID and customer UUID, and direct consent INSERT accepted. It did not have an Owner session or cookie from either shop.
- Both attempted event inserts used explicit `BEGIN`/`ROLLBACK`; neither persists, and the disposable database was dropped.
- Reproduced tool receipt: `G11_059_SQL_ROLE_ACTOR_FORGERY_REPRODUCED_HOLD` **exit 2**, `actorAuthenticated=false`, `syntheticWriteAccepted=true`, `crossShopForgeryAccepted=true`, `syntheticConsentRolledBack=true`, `databaseDropped=true`, `disposableDockerRemoved=true`, `other059TestsPassed=true`, `productionDatabaseMutated=false`.

### Precise trust boundary

1. Immutable canonical `sql/054_marketing_consent_events.sql` grants direct `SELECT,INSERT` on `marketing_consent_events` to the **ordinary shared POS SQL role**, guarded by FORCE RLS that trusts the caller-settable `app.shop_id` context.
2. The table's append guard verifies an active `memberships` row for the **supplied `actor_id`**; it does not prove the SQL caller is that Owner.
3. Candidate `sql/059_marketing_consent_authority_row_locks.sql` adds membership and customer locks. Those eliminate selected revoke/archive races but **still trust caller-supplied tenant GUC and Owner UUID**.
4. A web route's authenticated user and CSRF checks are a different layer; direct SQL access bypasses them. **Do not conclude from this reproduction that unauthenticated public HTTP visitors can call the endpoint.**

This proves a dangerous capability for anyone who obtains the ordinary SQL credential or gains arbitrary SQL execution with its privileges. The exploit would be damaging as consent provenance is used to authorize future customer marketing.

## Mandatory repair before release

- **Revoke generic app-role direct `INSERT`** on the consent ledger, including column grants and equivalent writable views/functions. Do not modify original 054 checksum or the 059 candidate in place once released; request the **next unused forward-only migration number** from A00.
- Reuse the existing Fastify session, `ozzyl_session` HttpOnly cookie, session-token hash lookup, OWNER membership, tenant scope and CSRF assertions. Implement **a separately privileged, server-only command gateway** (not a duplicate auth or consent engine). Its *authoritative* INSERT must prove a currently live session belongs to the submitted Owner, active membership and customer under the same transaction and locks. The generic `ozzyl_app` credential must be incapable of invoking the privileged append independently.
- Ideally hide ledger INSERT behind an owner-executed restricted function that verifies session hash against `sessions` without exposing hashes and does not accept arbitrary self-declared actor authority. No broad direct INSERT grant to the dedicated role if avoidable; apply a narrow execution grant only.
- Preserve canonical `id` and `verification_ref`, append-only event history, CAS revision/idempotency, existing customer consent source, no invented verified-customer identity and optional Marketing OFF/default POS billing unaffected.
- Demonstrate both **same-shop AND cross-shop negative controls** return real denial under ordinary SQL credential, then positive valid authenticated Owner opt-in/revoke, revoked session/Owner/customer cases, concurrent lock serialization, replay, two-tenant RLS, and full backup-restore parity. No `OPT_IN` provenance may originate from a claimed UUID alone.
- Keep 059 and any remediation in the Consent owner's separate review lane. No force merge, no migration to production, no marketing outbound activation. Draft Dealer PR #14's 056–058 security is independent but shares cutover/migration owner.

## Status
- **Issue [#17](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/17) OPEN** — verified reproduction; remediation remains **UNIMPLEMENTED**.
- Dealer PR [#14](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/14) **DRAFT**; hardware UAT [#11](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11) OPEN.
- No production source, data, schema, media or money mutated.
