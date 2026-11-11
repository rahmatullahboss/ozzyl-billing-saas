# G11 — Consent 060 Fail-Closed Containment and Live Session-Role Security Review
**Date:** 2026-11-11 (Asia/Dhaka)  
**Scope:** Security containment only. **Not implemented in main, not live.**

## Branch and lineage
- Reviewed canonical Consent 054 / proposed 059 branch `task/a00-g11-cp86-consent-059-20261111@9b39c4079b65098f6794e746cf92b9636ac03636`.
- Independently reproduced same- and cross-tenant SQL-role `OPT_IN` actor forgery in `review/g11-consent059-actor-forgery-20261111@465000ec49d7c4908733c6cafde6cc608b27c668`.
- Candidate containment branch: `task/g11-consent060-failclosed-20261111`, latest QA/report source `39b18a0f1fcda4a96aae722cc93f26aa2ef82f4f`.
- `060_marketing_consent_generic_writer_lockdown.sql` is **tentative next slot** and requires final A00 migration number/ownership coordination. Original `054` and `059` SQL bytes were **not changed**. The candidate has 56 immutable manifest entries.
- This branch deliberately retains the older 059 branch’s Dealer 056–058 schema and is significantly diverged from current main. **Never merge the full branch blindly.** Integrator must selectively reconcile the security delta, review all overlap and rerun exact-main tests before approving.

## What is implemented

1. **PostgreSQL 18 forward-only 060 SQL:** ordinary `ozzyl_app` / PUBLIC direct table- and column-level `INSERT` on `public.marketing_consent_events` is revoked, alongside the 059 `marketing_consent_lock_authority` SECURITY DEFINER helper EXECUTE. The migration explicitly rejects a residual direct grant. `SELECT` and forced RLS remain, append-only triggers remain and other POS invoice privileges remain.
2. **Repository fail-closed:** `src/marketing-consent-pg-repository.ts` rejects every `SERIALIZED_WRITE` with HTTP-compatible `503 / CONSENT_WRITER_NOT_READY`, before SQL authorization or INSERT. Read-only scoped timeline remains supported. No sender, outbound message, consent pseudoproof, new auth engine or privileged session writer has been installed.
3. **Local-only red-team fixture:** `scripts/g11-consent060-failclosed-pg18.mjs` uses randomly named disposable PostgreSQL 18, loopback-only port, synthetic shops/Owners/customers, exact source SHA and cleanup checks.

## Exact QA results

On runtime source `68dfbe3c0a6551a21ba84c58e16e8ea1ee631f78`:
- **`G11_CONSENT060_FAIL_CLOSED_QA_PASS`**: 56/56 migration apply, **56/56 checksum replay skipped**. Direct same-shop AND foreign-shop forged `OPT_IN` under ordinary POS SQL credential: **both denied with SQLSTATE 42501**. Table INSERT false, all column INSERT false, helper EXECUTE false, RLS FORCE true.
- **Read-only consent history**, tenant-scoped access and ordinary POS invoice SELECT preserved; repository owner write explicitly returns **503**.
- **TypeScript `npm run typecheck` and full `npm run build`: PASS**, with previous non-blocking Rollup advisory warnings.
- Focused RI-07 core/HTTP, Dealer and migration native tests: **28 PASS / 0 FAIL** (preceded a TS-only guard refactor; runtime auth/migrations unchanged, but final exact branch full native/browser regression has NOT been run).
- All temporary PG18 containers removed. `productionDatabaseMutated=false`.
- Source `aab555c7c4fe6c5ba227197b5292b91989f09245` added a separate optional synthetic negative control, still under disposable PG18:
  `G11_LEGACY_APP_ROLE_OWNER_SESSION_FORGERY_HOLD`, exit **2** — generic POS SQL role can insert a synthetic Owner's valid session token hash and the unmodified `actorFromRequest()` and `shopActor()` accept that Owner identity. `legacyOwnerSessionForgeryReproduced=true`. No real account used.

### Live database: READ-ONLY ACL metadata
Executed `G11_LIVE_AUTH_ACL_READONLY=YES` against the validated running Compose DB `ozzyl-billing-postgres-1`, with **one read-only transaction returning boolean privilege metadata only**, source `39b18a0f1fcda4a96aae722cc93f26aa2ef82f4f`.

`G11_LIVE_AUTH_ROLE_PRIVILEGES_READ_ONLY` exit 0:
- **`ozzyl_app` has INSERT on `sessions`, `users`, `memberships`, `identity_tokens`** and SELECT/DELETE on `sessions`. Generic role is not superuser.
- Running live schema has **35 migrations** as independently observed in the read-only metadata query.
- `sessionRowsRead=0`, `customerRowsRead=0`, `secretValuesRead=0`, `productionDatabaseMutated=false`.
- The live audit proves the risky permissions exist; **it does NOT prove any actual production account has been exploited**.

## Why a normal Consent writer cannot safely be enabled yet

The current app SQL role can mint arbitrary `sessions` records and INSERT `memberships`. A future Consent writer that trusts only a cookie whose hash appears in `sessions` is not a complete defense against compromise of that SQL role. Legacy auth and identity issuance require **a separate authenticated privileged issuance boundary** before generic INSERT/UPDATE/DELETE grants are removed. Blindly REVOKEing them in production today risks breaking legitimate login/signup, Google auth and staff invitation.

## Unresolved release blockers
1. [Issue #17](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/17): session-bound, least-privileged Consent Writer with positive owner write/revoke tests and negative cross-shop SQL tests **NOT IMPLEMENTED**. Candidate 060 currently disables consent writes entirely.
2. [Issue #23](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/23): live generic SQL-role session/user/membership issuance privileges. Must use existing Fastify/Capacitor auth, introduce a separate server-only writer and forward-only hardening migration without breaking legitimate login. Negative synthetic session minting and membership insertion tests required.
3. [Hardware UAT #11](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11): physical printer/scanner/cash drawer still pending. Dealer [Draft PR #14](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/14) is independent, production HOLD.
4. Full latest-main reconciliation, final reserved migration number, immutable checksum, 56+ Native/Browser/Android regressions, independent encrypted DB **and actual media-byte** restore, atomic cutover/failback and signed A00 release review still required.

**DO NOT deploy 060 in isolation, do not enable Consent or marketing transport, do not merge the older 059 branch, and do not revoke session privileges live without an alternative working authenticated issuance path.**

**Outcome:** A tested fail-closed security containment candidate and verified live role-ACL finding, not a completed/activated feature.
