# Agent 12 — Post-064 Session Revocation Boundary (2026-11-13)

**Issue:** [#23](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/23)
**Owner:** Agent 12; A00 alone handles main integration and production rollout.
**Branch base before this patch:** `task/agent12-identity-pg18-cert-20261112@f432f810300147238849702c0121b4f20d5df07f`
**Disposition:** SOURCE CANDIDATE FOR A00 REVIEW; PRODUCTION SECURITY HOLD.

## Reuse / changes
- Reused existing Fastify/Capacitor auth, `authControlClient`, password login, session writer, invitation and staff-lifecycle code. No alternate auth implementation.
- `/api/auth/logout` revokes the cookie hash through dedicated trusted auth-control SQL, not the generic `ozzyl_app` pool. Password reset and cashier disable already revoke through trusted control transactions.
- Hardened auth-control writer credential separation against the consent writer and restricted privileged role membership.
- `docs/security/UNNUMBERED-auth-session-delete-lockdown.sql`: **unnumbered, NOT manifest-registered** candidate to revoke generic `sessions.DELETE`, deny other session mutations, require trusted control revocation. It was applied only to disposable PG18 for the QA proof. A00 must reserve an unused number after reconciling 065 and all concurrent migration candidates. Never modify historical 061–064 checksums.
- `scripts/agent12-session-delete-candidate-pg18.mjs`: isolated loopback Docker PG18, 60 canonical migrations, 60/60 replay, applies proposal only inside disposable DB, exercises generic-role negative ACL and trusted password/login/logout via actual Fastify HTTP injection, then removes container. No production mutation.

## Fresh local tests
- Existing branch baseline 061–064 PG18: PASS; 60/60 canonical apply and 60/60 checksum replay, 13 denied identity writes, 4 protected SET ROLE denials; synthetic Google verifier, invite/replay, reset, logout, expiry, cross-shop scope PASS. This baseline explicitly still permitted generic DELETE.
- Proposed DELETE lockdown disposable PG18: `AGENT12_SESSION_DELETE_CANDIDATE_PG18_PASS`; canonical apply/replay PASS, generic session INSERT/DELETE and membership INSERT denied, control role can DELETE, genuine password login/logout PASS, revoked cookie returns 401, cross-shop denied, Docker removed. SQL candidate SHA-256: `4566857df81f9ffefb611649ab7fa9e838d4e9b4e865088574b57de74e079206`.
- `npm run typecheck`: PASS.
- `npm run build`: PASS (Vite client + Fastify/esbuild API).
- Focused Node tests including A00 064 readiness: 14/14 PASS.
- **Real Chromium + PG18 browser PASS:** `AGENT12_RUN_BROWSER=YES AUTH062_LOCAL_ONLY=YES node --import tsx scripts/agent12-session-delete-candidate-pg18.mjs`; 390px React/Vite + Fastify/PG18 password login, session persistence after refresh, mobile drawer logout, old cookie 401, signup 403. This is browser/HTTP authentication, not a stubbed login.
- **Not yet certified:** comprehensive desktop/tablet/Android browser matrix; real signed Google ID token; actual transactional email delivery; public signup-to-verify; independent encrypted PG18 production-copy + R2 private-media paired restore; live post-change ACL; 61+ canonical migration ledger and exact integrated main SHA.

## Actual production ACL metadata (2026-11-13, read-only; no production writes)
- Canonical `ozzyl-billing-postgres-1` Compose project verified; live ledger **60**.
- Generic `ozzyl_app`: sessions SELECT=true, INSERT=false (table+column), UPDATE=false (table+column), **DELETE=true**, TRUNCATE=false. Users INSERT=false, password/email verification UPDATE=false; memberships INSERT/role/active UPDATE=false; identity token and Google identity INSERT=false.
- Trusted auth-control group sessions DELETE=true; session issuer INSERT=true / session SELECT=false. Generic app not a member of session/control/consent/dealer privilege groups, not superuser/BYPASSRLS.
- Checked private Dealer/Consent functions: no generic-app nor PUBLIC EXECUTE.
- Commands: `G11_LIVE_AUTH_ACL_READONLY=YES node scripts/g11-auth-role-live-readonly.mjs` and `AGENT12_LIVE_ACL_READONLY=YES node scripts/agent12-live-auth-acl-readonly.mjs`.
- No user, session, customer rows or secrets selected. This proves **production lacks forgery INSERT privilege but still retains global DELETE privilege**. Proposed DELETE lockdown not deployed.

## A00 hard gates
1. Review and non-force forward-port this patch onto latest main. Current branch diverged (33 main commits ahead of the older branch base in pre-handoff comparison); do not blindly overwrite main app.ts.
2. Confirm numbering, migration checksum and deployed ledger. Ship runtime with trusted logout before/reconciled with DELETE revocation. Revoke generic session DELETE only after necessary trusted SQL credentials exist; no app credential may SET ROLE into control/issuer.
3. Read-only audit actual production role metadata without selecting session/customer rows; verify no table/column UPDATE/INSERT/DELETE/TRUNCATE privilege or unsafe PUBLIC EXECUTE remains.
4. Run actual signup/verification/Google/provider/browser/Android positives and forgery/revocation/cross-shop negatives on isolated release candidate SHA; keep public signup OFF until certified.
5. Require successful encrypted DB + private-media backup/independent restore, signed security decision, migration deploy/failback and production smoke before any GO. This task does **not** authorize production mutation or close Issue #23.

**Known residual threat:** Raw `app.shop_id` GUC can be changed by a holder of generic database credentials; FORCE RLS per-shop filtering does not by itself prove credential-compromise isolation. A00 must track this separately.
