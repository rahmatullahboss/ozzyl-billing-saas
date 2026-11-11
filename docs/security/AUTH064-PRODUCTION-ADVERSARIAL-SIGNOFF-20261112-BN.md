# Ozzyl Billing AUTH064 — live security release and adversarial acceptance

**Date:** 2026-11-12 (Bangladesh). **Ownership:** A00. **Scope:** Issue #17 (Owner consent SQL forgery, session identity), post-release read-only verification only. No marketing sender or provider payment activated.

## Verified production deployment

- Running checkout: `/data/pos/ozzyl-billing-release-auth064-20261112`; runtime source `e795f908943c0265c61003b20d0b810401b6083d`.
- Forward-only migration ledger: **60**, up to `064_membership_row_lock_anchor.sql`. Existing SQL migration history not rewritten.
- `ozzyl_auth_session_login`, `ozzyl_auth_control_login`, and `ozzyl_consent_login` are independent, inherited least-privilege server-side LOGINs. Ordinary `ozzyl_app` cannot mint sessions, insert users/Owner membership/Google identity/Consent events, update sensitive Owner/password flags, or become one of these roles. No `DATABASE_OWNER_URL` in the HTTP app.
- Live `/api/ready` returns 200; `/api/public-config` returns 200 with an existing well-formed Google GIS audience; `/api/auth/google/nonce` returns 200 and sets a Secure + HttpOnly + SameSite=Strict nonce cookie; anonymous `/api/me` returns 401.
- Product media remains mounted as a private host path; existing cash-refund writer remains configured. Ordinary billing SELECT remains allowed.
- Production encrypted PostgreSQL R2 backup: download checksum MATCH, isolated restore PASS; paired private media restore PASS (one referenced media object). The daily 03:25 UTC backup cron points at the tested AUTH064 release checker and retains the existing watchdog and unrelated jobs. The authoritative restricted log evaluated `HEALTHY` on 2026-11-12.
- External host CLI access to `https://billing.ozzyl.com/` encounters a Cloudflare Managed Challenge (HTTP 403 with `cf-mitigated: challenge`). This is *not* proof of an origin failure. Existing WAF rules were not disabled.

## Latest adversarial evidence — disposable PostgreSQL 18

- Branch: `task/auth064-postdeploy-adversarial-gates-20261112`; candidate first tested at `0b2e3c3f3e62cf63fce2ace831b8b2cfbd3ab9a2`.
- `scripts/consent063-authenticated-pg18.mjs`: 60/60 apply/replay PASS; direct generic-role session/identity/Consent forgery denied; actual HTTP password login, linked Google mocked-verifier callback, and Owner opt-in/revoke/replay PASS.
- New acceptance: **expired/revoked session denied by both HTTP and the independent Consent writer; cross-shop read/write denied; disabled Owner membership denied; archived customer opt-in denied; row-lock contention serialized with PostgreSQL lock-timeout evidence; no extra event persisted after denials**.
- Full native `npm test`: **497 PASS, 0 FAIL, 36 SKIP (533 total)**; `npm run typecheck`, `npm run build`, `npm run test:ops` (18/18) PASS; encrypted post-064 synthetic database restore PASS. All these tests run on disposable PostgreSQL; they do *not* modify production.
- `scripts/auth064-live-readonly-smoke.mjs`: read-only production permissions/health/nonce cookie/media/refund/backup/cron check PASS. No registration, real login, customer/financial mutation, email, SMS or WhatsApp send.

## Deliberately not certified

- **Real end-user Google GIS sign-in** using a genuine Google account/ID token: not tested by the agent. The backend verified-token path uses synthetic verifier only. Owner/operator browser UAT is still needed.
- **Physical printer, scanner and cash drawer**: hardware UAT stays in Issue #11.
- **G11 coupon, marketing provider, WhatsApp/SMS sending and loyalty**: Issue #12, independently gated; Consent opt-in does not authorize unsolicited sending.
- The next scheduled daily backup run needs normal watchdog review; manually invoked independent post-064 backup/restore already PASS.

**Conclusion:** Issue #17's database-level Consent forgery has been remediated and tested in production-readonly and adversarial PG18 evidence. Do not conflate closure of this specific defect with blanket certification of marketing campaigns, Google account human UAT or physical hardware.
