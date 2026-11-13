# Agent 12 — Identity & Authorization 061–064 Security QA (2026-11-12)

**Owner:** Agent 12 · **Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Base main SHA:** `c405dffa78bf2890025ae6a5a4b2c66c30318175`  
**Branch:** `task/agent12-identity-pg18-cert-20261112`  
**Disposition:** **A00 REVIEW REQUIRED / SECURITY RELEASE HOLD**. This source-level and disposable QA report is neither a production mutation nor a release authorization.

## Scope and source

Read `AGENTS.md`, mandatory engineering guardrails, tenancy/architecture ADRs, shared Web/Android runbook, and [Issue #23](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/23). Reused the existing Fastify/Capacitor identity engine. No historical migration, signup policy, email provider, tenant data, production database, Docker release, GitHub Actions or PR was changed.

## Exact canonical migration identity

Canonical `MIGRATION_FILES` contains **60 entries**, through `064_membership_row_lock_anchor.sql`. `065_g11_coupon_financial_ledger.sql` remains source-only, outside this manifest. Immutable SHA-256 of current 061–064 SQL:

| Migration | SHA-256 |
|---|---|
| `061_auth_session_writer_boundary.sql` | `9f49e7077be58eb06465d768421736a1a9c99496acc5cfee53ae36f4fb284df5` |
| `062_auth_identity_control_acl_lockdown.sql` | `714a68e8e9a5ea0484edd6bcea4cb8d872c7cde2f26a9dcbc9e9fb24b43f1730` |
| `063_consent_authenticated_writer.sql` | `640394b9117e27773fe9d37e80b789eb7cf0952cf4cbc8b95901028246c04743` |
| `064_membership_row_lock_anchor.sql` | `e66ef654498feaab4396531950c20884c43871c23aeeadd44b9ee63724ed4672` |

## Fresh isolated PG18 QA

Command (local-only, with source SHA pin):

```bash
env -u CI -u GITHUB_ACTIONS AUTH062_LOCAL_ONLY=YES AUTH062_EXPECTED_SHA=<SHA> \
  node --import tsx scripts/agent12-identity064-disposable-pg18.mjs
```

- Random disposable PostgreSQL 18 Alpine container with loopback-only ephemeral port and ephemeral synthetic SQL credentials; Docker removed on success, production mutation **false**.
- Fresh canonical migration apply **60/60**, replay **60/60 skipped**, no checksum or schema change.
- Generic `ozzyl_app` privilege denials: **7 existing + 6 additional** identity/session/platform attempts; session INSERT and UPDATE denied; user/password/email verify, membership INSERT/role/reactivation/revocation, Google binding and platform-admin INSERT denied; private Dealer/Consent functions denied.
- `ozzyl_app` cannot `SET ROLE` into four protected NOLOGIN groups. Trusted control writer and separate session issuer positive flows pass.
- Password login, synthetic linked-Google verifier login, invited cashier acceptance, invitation replay denial, password-reset single use and old-session invalidation, logout revocation, unissued and expired cookie rejection, unverified email login rejection pass.
- Cross-shop authenticated CASHIER membership denies other-shop Owner authority; two-shop FORCE RLS scoped reads return only the current shop row.
- Public signup **remains disabled**, even in the HTTP test. Existing browser signup E2E failure is **not** converted into PASS.
- Real Google signed ID token, actual transactional email, public signup-to-verify E2E, production session/role negative tests, Android device/browser E2E, independent encrypted R2 DB + private-media restore at this candidate SHA: **NOT CERTIFIED**.

## Minimal source hardening

`src/auth-session-writer.ts`: distinct session issuer now also rejects reused **password** from other privileged credentials and checks `AUTH_CONTROL_DATABASE_URL` and `CONSENT_WRITER_DATABASE_URL` besides Dealer and refund roles. Runtime requires session login not to be a member of independent auth-control/consent/dealer NOLOGIN privilege groups. Extended `tests/auth-session-writer-boundary.test.ts` coverage. No new auth engine; no SQL migration touched.

## Residual security blockers and GO gate

1. **Generic `ozzyl_app` retains `SELECT, DELETE` on all sessions**. A compromised generic SQL credential can revoke any user's session (availability/DoS). Changing this requires A00-approved forward-only migration and routing logout through a narrow trusted credential; **do not revoke in production ahead of compatible runtime**.
2. **Raw SQL tenant GUC remains caller-controlled**: `app.shop_id` only partitions RLS queries for the currently supplied setting. Holder of a generic app DB credential can select a different shop GUC, so **two-shop RLS scoping is not raw-SQL credential-theft isolation**. HTTP actor/membership tests deny cross-shop authority. Agent 12 explicitly reports this residual threat instead of claiming universal cross-tenant confidentiality.
3. Current app can mint Owner sessions only through separate trusted issuer in isolated PG18; does not mean current running production has been independently negative-tested at this branch SHA or that Issue #23 is closed.
4. A00 must verify immutable ledger/checksums and exact combined SHA, trusted credential provisioning and absence of role inheritance, live read-only ACL with zero user/session row reads, actual positive signup/email/Google/staff flows via safe dedicated QA, browser/Capacitor regression, and signed backup plus independent paired PostgreSQL/private-media restore with failback before production GO.

**Disposition: isolated source and PG18 regression ready for A00 review; no main merge and no deployment by Agent 12.**
