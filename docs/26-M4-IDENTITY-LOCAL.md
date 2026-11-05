# M4 — Verified Identity, Staff Invitations and Password Recovery (Local QA)

**Date:** 2026-11-05. **Branch:** feat/m4-email-identity.
**Scope:** Billing-only SaaS, no inventory.
**State:** Local tests only, NOT public production or real SMTP delivery.

## New behavior
- Unverified signup creates a shop with an unverified owner. Registration sends an expiring email-verification link; no session is created until the token is consumed.
- Email verification uses a crypto-random 32-byte token (SHA-256 hash stored, raw token only inside the mail), 24-hour validity, atomic one-time consumption, and session creation only after success.
- Owner adds new cashier by name + email only. The cashier starts with an inactive membership and impossible credential marker; an expiring invitation link allows the cashier to set their own password, verify their email and activate membership.
- Owner can see pending invitations, resend subject to cooldown, or cancel. Resend invalidates outstanding tokens; cancellation marks membership as revoked, invalidates tokens, and acceptance checks revoked status atomically.
- Password recovery request gives the same response for existent/nonexistent addresses, rate-limits requests and has a 90-second per-user cooldown. Reset link expires in 30 minutes, is single-use, and confirms a new password before revoking all active sessions.
- All links use configured APP_ORIGIN with an URL *fragment* instead of request query token; frontend strips it from history and has no-referrer meta policy.
- Default SMTP transport on local server is Mailpit loopback-only capture, not delivery to actual inboxes. Web UI/API: http://127.0.0.1:55493 ; SMTP: 127.0.0.1:55494. Container: axllent/mailpit:v1.30.4.
- Local Postgres migration sql/003_identity.sql adds email_verified_at, invite_revoked_at, identity_tokens with expiry/used_at and column-level grants.
- The app database role holds token **hashes** only; no raw tokens are persisted in DB, logs or API responses.
- Existing unverified local QA accounts are deliberately not auto-approved by the migration.

## Local commands and environment
- Run isolated services: docker compose -f compose.dev.yml up -d postgres mailpit (with OZZYL_BILLING_OWNER_PASSWORD in the local environment).
- npm ci ; npm run db:migrate ; npm run dev:api ; npm run dev:web
- Create only synthetic email addresses ending @example.invalid in the test suite.
- Open Mailpit UI at 127.0.0.1:55493 to inspect captured verification/invitation/recovery messages.
- For real SMTP use explicit SMTP_URL and SMTP_FROM, secure APP_ORIGIN, TLS and provider credentials. Never commit credentials or allow public access to the QA mailbox.

## Verified test coverage
- New owner cannot log in until verified; verify token consumed once; session created after verification.
- New staff account inactive until invitation accepted; cashier creates a bill only after verification.
- Resending a recent invite is limited; an old invitation becomes invalid after resend; canceled invitation cannot be accepted or resent.
- Invalid/reset-reused token rejected; reset revokes old sessions; old password fails and new one succeeds.
- Reset request response for unknown/known account has identical JSON payload. Production still requires an independent timing and abuse review.
- Browser tests: signup email link, staff invitation, owner/cashier access control and receipt, mobile billing, actual user-facing password reset, platform admin renewal and audit.
- Dedicated PostgreSQL restore includes users, verification counts and identity token counts. No offsite backup is claimed.

## Verified local release gate
- npm run verify:release-local: TypeScript PASS; 7/7 unit and real-PostgreSQL API tests PASS; Vite build PASS; Chrome desktop/mobile/identity/platform E2E 4/4 PASS.
- Independent isolated PostgreSQL 18 restore PASS including 11 identity/financial parity metrics and forced row-level security.
- npm audit --omit=dev --audit-level=high: zero reported vulnerabilities after upgrading Nodemailer to version 10.3.1. The initial version 7 audit failed and was NOT retained.
- All mail was delivered to local Mailpit loopback capture. No real customer email, deployment or production data used.

## Known limits and release blockers
- Local Mailpit is NOT a real transactional email provider. Production SMTP, deliverability, DKIM/SPF/DMARC, bounce handling and secure mail retry/outbox must be reviewed.
- The SMTP send is synchronous after commit; failed mail may leave a pending account until resend. A durable job/outbox pattern is recommended before public scale.
- Existing registered email cannot currently be newly invited to a second shop; returns a clear conflict. Multi-shop membership onboarding is a later upgrade.
- Forgotten-password anti-enumeration timing still requires hardening; equal JSON alone is insufficient.
- Platform Super Admin MFA is NOT implemented, nor platform admin recovery and independent pen-test.
- Signup is intentionally blocked when NODE_ENV=production until production checks are complete.
- Physical thermal printer testing, VAT/NBR receipt applicability, encrypted offsite backup and pilot owner acceptance remain pending.
- The app is not automatically deployed. GitHub Actions/CI remain disabled; GitHub is private source backup only.

## Research
https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html
https://cheatsheetseries.owasp.org/cheatsheets/Email_Validation_and_Verification_Cheat_Sheet.html
https://nodemailer.com/smtp
https://mailpit.axllent.org/docs/install/docker/
https://mailpit.axllent.org/docs/api-v1/
