# Agent 12 — Auth P0 / G12 effective-role certification (2026-11-14)

**Owner handoff:** Agent12 → A00. Source baseline `c1325657a2c19eda6fd2d2e9543dfd5a701862fb`. Isolated branch `task/agent12-c132-auth-g12-cert-20261114`.

**Status: LOCAL AUTH/G12 QA PASS; PRODUCTION / MIGRATION RELEASE HOLD.**

## Reconciliation and ownership

- Started from the **specified A00 integration SHA** instead of merging either stale Agent12 branch. Current published `origin/main` (observed `649492e87a7d1009d4261227313e3fd983efbd69`) does **not** contain that commit, nor the G12 routes/trusted logout. A00 must decide a reconciled integration destination: no blind merge and no Agent12 production deploy.
- Reused existing Auth Control, Session Writer, auth cookies, Fastify signup/login/reset/invitation, Google proof/nonce, G12 held-cart routes/repository and server-side RLS function. No duplicated auth writer or route and no change to rollout flags outside isolated QA.
- Existing canonical migrations 061–064, 065–069 remain byte-for-byte untouched. Canonical manifest has **65 files through 069**. Provisional G12 `sql/candidates/070_g12_held_carts.sql` is NOT registered and 070 must NOT be claimed by Agent12.
- New forward-only `sql/candidates/UNNUMBERED_auth_p0_session_delete_lockdown.sql`: preflight verifies trusted control role attributes and separation; then `REVOKE DELETE ON public.sessions FROM PUBLIC,ozzyl_app`; postcondition tests effective privileges (table and column INSERT/UPDATE, DELETE, TRUNCATE, SELECT), role inheritance and trusted Control DELETE / Session Writer INSERT. No LOGIN/password/grant to app. A00 must approve and assign a future unreserved migration number; candidate is deliberately not in `src/migration-manifest.ts`. The candidate neither deletes nor rewrites old sessions. Existing synthetic committed session row survived application in QA.
- The SQL candidate must be rolled out **after** verified trusted logout runtime and credential provisioning. A00 should stage compatible runtime and new ACL atomically/fail closed.

## Test procedure (not a CI bypass)

The connected local workspace sets `CI=1`. QA was run with that flag **unchanged** under a purpose-built `--isolated-only` guard requiring an exact local HEAD SHA, `GITHUB_ACTIONS` absent, a uniquely named Docker `postgres:18-alpine` instance bound to `127.0.0.1` and isolated random role passwords. No remote Actions, Codespaces or production QA write. The script aborts otherwise.

```bash
AUTH062_LOCAL_ONLY=YES AGENT12_RUN_BROWSER=YES \
AGENT12_EXPECTED_SHA=<exact-task-branch-HEAD> \
node --import tsx scripts/agent12-a00-g12-effective-role-pg18.mjs --isolated-only
```

This suite migrated an **empty disposable PG18** with 65 canonical files and checked 65/65 checksum replay, then applied the unnumbered Auth DELETE candidate and G12 provisional 070 only inside that disposable DB. No live migration ledger, production DB, customer/session row or real email mailbox was accessed. Disposable Docker removed even after failed assertions.

### Real positive/negative evidence

| Surface | Verified outcome |
| --- | --- |
| PostgreSQL 18 | 65 canonical apply + 65 checksum replay PASS; pre-existing committed session row unchanged by candidate; generic DELETE allowed **before** candidate and denied **after** |
| Auth positive/negative routes | 18 grouped signed-off assertions for two-shop signup, real app-generated loopback SMTP verify/reset/invite tokens, unverified login denial, verified Owner login, Cashier invite/accept, replay denies, Google-linked login with nonce/unverified/unlinked negatives, reset and session revocation, restricted writer identities |
| G12 Owner/Cashier/SQL/HTTP | **52/52 PASS = 20 positive and 32 negative**; **9 of the negative tests** are real `ozzyl_app` role-switch, impersonation, GRANT, forbidden INSERT/DELETE/UPDATE commands rejected with SQLSTATE 42501 |
| Security negatives | Missing/fake/expired/logout-revoked bearer, revoked active Cashier membership, cross-shop shop swap, forged owner GUC and role headers, no CSRF header, foreign Origin, account switch, unverified identity, reset/invite replay |
| Actual restricted effective grants | `session_user=current_user` for all three separate logins; `ozzyl_app` session SELECT=yes, INSERT/UPDATE/DELETE/TRUNCATE=no; session issuer column INSERT=yes but SELECT/DELETE=no; Auth Control session SELECT/DELETE=yes, INSERT=no; protected `SET ROLE` capability=no, no superuser/BYPASSRLS/CREATEROLE and no cross-writer group inheritance |
| Browser | Real Chrome/React/Vite + Fastify + PG18 mobile login/refresh/logout/session 401, desktop signup→SMTP verify→authenticated billing, real browser G12 GET and cross-shop 403 PASS |
| Static/native | TypeScript `npm run typecheck` PASS, `npm run build` PASS, focused Auth and G12 tests **34/34 PASS** |

**Clarification:** Production-equivalent means real app routes, real restricted PG18 logins, permissions and real browser over loopback, **not** external Google signatures/transactional provider delivery or actual production.

## Release HOLD boundaries

1. The unnumbered DELETE candidate is **pending A00 approval and conflict-free version allocation**. G12's provisional 070 has a separate owner. Do not register/execute migration in production or enable `OZZYL_G12_HOLD_ENABLED` based on this report.
2. The existing production metadata-only audit tool explicitly refuses `CI=1`; it was **not run** in this attempt, and its guard was not bypassed. The positive read-only production result from the previous QA turn was from an earlier 61-ledger state, **not proof of current live grants**. A00 must independently audit the real post-deploy effective grants and role membership.
3. Genuine Google-signed ID token/JWKS and live transactional email receipt were **not certified**: Google identity verifier injected a deterministic QA proof, while all routing, nonce, persistence, invitation/reset and session logic used real modules; email delivered to loopback SMTP only. Hardware Android/HTTPS Cloudflare ingress not certified.
4. The DB raw `app.shop_id` GUC is caller-writable if ordinary SQL credentials are compromised. G12's SQL permission relies additionally on an unguessable live bearer; a stolen bearer is another threat class. Database-only GUC isolation is **not** proof against credential theft for other tables; G12 activation must not be inferred from this synthetic QA alone.
5. A00 must reconcile `c132565` with current `main`, verify no unrelated work was overwritten, certify exact combined SHA, review backup/private-media restore and staged rollback, then decide HOLD/GO with an authorized release operator. Public signup and G12 production rollout stay OFF until their own approval. Do not close Issue #23 merely because these tests pass.

**Production ACL writes:** NONE. **Production deploy:** NONE. **Historical migration edits:** NONE.
