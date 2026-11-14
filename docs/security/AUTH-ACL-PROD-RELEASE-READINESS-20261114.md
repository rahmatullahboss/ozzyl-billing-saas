# Auth ACL production release readiness — Agent 12 independent evidence (2026-11-14)

## Identity, scope, and authority

- Repository: `rahmatullahboss/ozzyl-billing-saas`
- Reviewed source base: `integration/a00-feature-followup-review-20261114` at `57e439169ef82353c3b51758bb65c5d62555f692`.
- Task branch: `agent/auth-acl-readiness-20261114`; A00 owns all final integration.
- Changed files: this evidence and `scripts/auth-acl-release-matrix-pg18.mjs` only. No runtime auth writer, production config, credentials, migration manifest, numbered migration or live database modified.
- Status: **local software-security proof PASS; independent production Auth ACL release HOLD**. Do not claim production GO from disposable PostgreSQL evidence.

## Verified current canonical source

- Canonical migrator applied **67/67**, replay **0 applied / 67 skipped** on disposable PostgreSQL 18. Canonical source includes 061 Session Writer and 062 Auth Control Writer.
- Before any proposed delta, canonical `ozzyl_app` **still has `DELETE` privilege on `public.sessions`**. This is an actual release blocker, not merely a documentation concern.
- The reviewed `sql/candidates/UNNUMBERED_auth_p0_session_delete_lockdown.sql` (SHA-256 `b39740049adeec9ffee1ec1f91d0502323c066586b52f1ae5c2260ffa7b97857`) was executed **only on isolated QA PostgreSQL**, after all 67 canonical migrations and before Auth API tests.
- The candidate keeps existing sessions, revokes `ozzyl_app` session DELETE (as well as preventing INSERT/UPDATE/TRUNCATE), preserves generic session SELECT, and retains session DELETE only for the separately authorized Auth Control role. This is **not an approved or numbered production migration**.
- Historical 001–081 SQL remains immutable; 070 (G12) and 079 (G10) remain separately reserved/unregistered. A00 must allocate an unoccupied forward-only Auth migration number after checking the then-current manifest and `origin/main`, and review both migration order and prior migration checksums. Do not self-select 070/079, rename an applied file, or silently register the candidate.

## Tests run on exact reviewed base

| Local check | Result | Why run |
| --- | --- | --- |
| `AUTH062_LOCAL_ONLY=YES AGENT12_EXPECTED_SHA=57e439169ef82353c3b51758bb65c5d62555f692 node --import tsx scripts/agent12-a00-g12-effective-role-pg18.mjs --isolated-only` | **52/52 PASS** (20 positive, 32 negative; 9 escalation denials) | Real Fastify/PG18 Auth HTTP + G12 negative authorization and session isolation; existing suite reused once |
| `AUTH062_LOCAL_ONLY=YES node scripts/auth-acl-release-matrix-pg18.mjs` | **116/116 PASS** (11 allowed/positive, 105 rejected/negative checks) | New independent effective role, ownership, grants, forbidden direct SQL and function access matrix |
| `AGENT12_LIVE_ACL_READONLY=YES node scripts/agent12-live-auth-acl-readonly.mjs` | **NOT RUN / blocked by CI environment preflight** | Guard refused live metadata audit as designed; guard was not bypassed |

The matrix starts a random-named loopback-only, RAM-backed PostgreSQL 18 container, applies the existing 67 checksummed migrations, tests the unnumbered delta without registering it, authenticates distinct real PostgreSQL logins, tests allowed and denied SQL, emits **no credentials**, and destroys the disposable container. No synthetic test certifies real external Google tokens, live production role grants or actual production sessions.

### Production-equivalent positive/negative privilege matrix (after QA-only lockdown)

| Principal | Permitted capability verified | Forbidden capability verified |
| --- | --- | --- |
| `ozzyl_app` | `sessions SELECT`; normal billing writer privileges not changed by candidate | Session INSERT/UPDATE/DELETE/TRUNCATE; insert global users/shops/memberships/tokens/Google identity; sensitive identity/control-column updates; `SET ROLE` privileged groups; protected Dealer/Finance/Coupon direct writes and private functions |
| Distinct Session Writer LOGIN inheriting `ozzyl_auth_session_writer` | Session INSERT via column grant; actual authenticated password/Google-synthetic login | Session DELETE; control-role inheritance; Coupon financial INSERT |
| Distinct Auth Control LOGIN inheriting `ozzyl_auth_control_writer` | Session DELETE; trusted logout, invitation, password reset and revocation through Auth HTTP | Session INSERT/mint; session writer inheritance; Coupon financial INSERT |
| `ozzyl_auth_session_writer`, `ozzyl_auth_control_writer`, `ozzyl_coupon_writer`, `ozzyl_dealer_platform`, `ozzyl_consent_writer` | Dedicated `NOLOGIN` groups with restricted grants | LOGIN, superuser, BYPASSRLS, CREATEROLE, other privileged attributes; generic app group membership |
| `ozzyl_owner` | Owns verified 14 protected identity/control/financial relations; runs migrations | Must **not** be exposed to the ordinary Fastify HTTP container |

The new matrix verifies actual PostgreSQL `42501` on unauthorized generic direct SQL, not merely static source strings. Sensitive-column updates, Dealer and Consent private-function invocation privileges, group membership and protected table ownership were verified. Product checkout/invoice financial writes intentionally remain within the existing canonical authenticated billing service; "deny unauthorized Finance" must **not** mean disabling legitimate tenant-scoped checkout.

### Verified Fastify/identity security behaviors

Existing 52-case suite confirms authenticated password login, logout, revoked/expired session denial, signup email verification/replay rejection, staff invite/revocation, reset/replay/password invalidation, Google login against a **synthetic authoritative verifier only**, nonce/replay/mismatch rejection, CSRF and foreign-Origin denial, two-shop authorization, cashiers denied Owner capabilities, forged role header and forged tenant GUC denial, and nine privilege-escalation denials. Google real provider token certification remains outside this test. G12 is enabled **only inside disposable QA**, not in production.

## Independent production release dependencies / mandatory HOLDs

1. **Production operator environment:** Run the existing protected metadata-only Auth ACL and actual effective-login/ownership/ACL audit on a genuinely authorized non-CI operator machine, against the exact production database target. The current connector's `CI` flag caused `agent12-live-auth-acl-readonly.mjs` to stop by design; do not unset flags to bypass it.
2. **Exact live source and database:** Read the current production migration ledger, checksums, role attributes, ACL effective grants (including column grants, PUBLIC, membership inheritance, object ownership), provider/login credential separation and current Fastify runtime image. Current production may have fewer than the QA canonical 67 migrations. Resolve mismatches before proceeding.
3. **A00 migration reservation/review:** Approve a new forward-only number for the verified Session DELETE lockdown, reconcile the actual canonical namespace, maintain historical checksums, dry-run an authentic populated restore and replay, and verify the rollback **plan** (without reopening the insecure generic DELETE grant). Do not modify live ACL yet.
4. **Secret/runtime deployment:** The distinct Auth Session and Auth Control LOGINs must be independently provisioned, actually inherit only their specific `NOLOGIN` group, have nonreused credentials, and be deployed atomically with the Auth ACL. Probe login/logout/reset/invite and CSRF/cross-shop denial from the exact restricted runtime before declaring readiness.
5. **Recovery and production mutation gates:** Fresh encrypted DB + private-media R2 backup and independently verified restore applicable to the real live database, checksum/ACL readback and app-only failback must be approved before any live schema/runtime change; existing G20 recovery blockers remain separate.
6. **Post-deploy acceptance:** Authenticated real production-safe login/logout, revoked cookie, password-reset/invite safe synthetic accounts, owner/cashier/two-shop isolation and release health check must pass. Production Google provider changes are prohibited; do not claim real Google token test.
7. **Keep G10/G12 off:** No Exchange posting, Hold activation, new live provider, payout or campaign activation as part of this Auth release. A00 owns integration and bug fixing.

### GO/HOLD verdict

**Local code/security acceptance: PASS. Production Auth ACL release: HOLD.** Only the scoped role and SQL evidence is ready for A00 review. The unnumbered candidate remains unregistered, production grant metadata is unverified, and the authorized current-backup/restore + runtime/cutover evidence is missing. No production ACL migration was executed.

### Risk-based QA reuse

No duplicate six-shard full regression, stock suite, Android suite, R2 backup drill, or real merchant provider transaction was run: their code paths are unchanged by this test/docs-only branch. A00 should run only migration, auth, tenant/RLS and focused release smoke gates on the eventual integrated **exact SHA** once migration/runtime/config changes are approved.
