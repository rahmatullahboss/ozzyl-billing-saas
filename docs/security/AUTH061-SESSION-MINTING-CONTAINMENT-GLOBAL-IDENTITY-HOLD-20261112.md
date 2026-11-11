# Consent #17 → Auth Session 061 containment / Security HOLD

**Date:** 2026-11-12 (Asia/Dhaka)  
**Owner:** A00 integration/security coordinator; isolated candidate branch `task/auth-session-containment-061-hold-20261112`  
**Base:** G11 `060` candidate `72f17841db21e2b89dbf4b622d6d10752a4fcd6e`  
**Deployment:** **NONE**. This is an untested follow-on implementation candidate, NOT an approved live migration.

## Evidence / attack surface

- `060` (candidate) denies generic `ozzyl_app` direct `marketing_consent_events INSERT` and `marketing_consent_lock_authority EXECUTE`; application consent writes return `503 CONSENT_WRITER_NOT_READY`. Consent reads and Billing remain usable in its isolated PG18 evidence.
- Historic `001_init.sql` grants `ozzyl_app INSERT ON sessions`, while `src/auth.ts/createSession` uses that same ordinary app pool. A synthetic disposable PG18 test reported an unauthorized Owner session could be minted by direct SQL.
- **Further source-backed control-plane risks, not yet contained:** `003_identity.sql` grants broad `users.password_hash UPDATE`; `001_init.sql` grants `memberships INSERT` to the app role, which can forge OWNER membership of an existing shop; `009_google_identity.sql` can grant `google_identities INSERT`; and `003_identity.sql` grants `identity_tokens INSERT`. These require independently scoped attack tests and privilege-boundary fixes. Closing the sessions INSERT path **does not** certify global identity security or permit Consent Writer activation.

## Provisional 061 candidate change

1. New append-only `sql/061_auth_session_writer_boundary.sql` creates a NOLOGIN `ozzyl_auth_session_writer` permission group (no login secret in migrations), revokes table- **and column-level** `sessions INSERT` from PUBLIC/`ozzyl_app`, grants only INSERT of `token_hash,user_id,expires_at` to the group, and fails migration if generic SQL can still mint a session or inherit the group.
2. Existing `src/auth.ts/createSession` delegates only session minting to `src/auth-session-writer.ts`. It accepts an optional `AUTH_SESSION_DATABASE_URL` from the server environment, **never** falls back to the merchant DB login, owner migration login, Dealer or cash-refund executor, checks same database and distinct login/password, and checks the real PostgreSQL `session_user/current_user` plus inherited group and role attributes before writing.
3. Missing, misconfigured or insufficiently privileged writer returns `503 AUTH_SESSION_WRITER_NOT_READY`, with no session cookie. Existing session reading and logout/revocation continue using the generic app pool.
4. No new public auth route, frontend/Android auth engine, consent enablement, user role or financial writer introduced.

**Important operational consequence:** applying 061 while an old app binary still uses `ozzyl_app` to create sessions will break login. Deploying new code without a correctly provisioned private writer credential likewise breaks login. **Do not deploy either half independently.** An atomic reviewed maintenance/cutover plan and rollback evidence are mandatory.

## Provisioning outline — never paste a real password into SQL, GitHub or chat

A privileged database administrator should provision a **separate LOGIN** with a random managed secret, `INHERIT`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOREPLICATION`, `NOBYPASSRLS`; grant membership in the `ozzyl_auth_session_writer` group using PostgreSQL 18 `WITH INHERIT TRUE, SET FALSE`. Configure `AUTH_SESSION_DATABASE_URL` only in the server secret store. Its username/password must be distinct from ordinary POS, schema owner, Dealer and cash refund roles; its host/port/database must match the application database.

A00 must review the final SQL privilege matrix and ensure that the server's two database connections are not bridged to clients or to arbitrary query execution. Do not grant the NOLOGIN writer group to `ozzyl_app`, PUBLIC, database users who can switch role, or untrusted third parties.

## Required QA and release gates

- [ ] A00 centrally reserves the number **061** after reviewing concurrent migrations; do not silently re-number a migrated file.
- [ ] Rebase/reconcile **latest main** and 056–060 lineage. This branch is based on G11's divergent candidate, not clean current main. No force merge.
- [ ] Run `npm run typecheck`, focused `node --import tsx --test tests/auth-session-writer-boundary.test.ts`, then full relevant authentication/Android/API regression on exact candidate SHA.
- [ ] Run **local disposable PG18** `AUTH061_LOCAL_ONLY=YES AUTH061_EXPECTED_SHA=<exact-SHA> node --import tsx scripts/auth-session061-disposable-pg18.mjs`. It must apply/replay **57** checksum-locked migrations, deny same/cross-shop forged session inserts, permit only trusted credential to mint sessions, preserve read/logout, retain 060 Consent fail-closed and report other unsafe identity grants.
- [ ] Test verified password login, Google login, verified-email auto-login, staff invitation, role revoke, logout and password reset with a real isolated writer credential; both normal web client and existing Capacitor Android auth cookie transport.
- [ ] Build **separate** SQL permission containment for `users.password_hash`, `memberships`, Google identity binding and identity tokens, with authorized backend writers for legitimate signup/staff/reset flows. Prove cross-shop forged OWNER membership and credential takeover are impossible from the ordinary DB role.
- [ ] No authenticated Consent Writer (or outbound marketing) until the entire identity/actor proof chain is independently certified. Preserve `060` fail-closed state, immutable consent log, RLS and revocation serialization.
- [ ] Run fresh restored-production-copy migration/replay, two-shop adversarial tests, independent R2 DB+media recovery and rollout/rollback/health checks before any production mutation.

**Status:** Candidate source only. **Auth security: HOLD. Consent Writer: HOLD. Main merge: NO. Production: NO.** No local tests were run for this new 061 source when this document was authored; test scripts are not PASS evidence.
