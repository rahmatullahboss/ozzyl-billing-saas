# Resend transactional email integration — 2026-11-05

## Scope
Ozzyl Billing SaaS, billing-only. Verification, invitation and password reset email delivery now supports two server-only providers. No inventory.

## Verified sending domain
Connected Resend account lists ozzyl.com as verified and sending enabled (region ap-northeast-1). This verifies domain status, not the current local API key's sending ability. Suggested sender: Ozzyl Billing <no-reply@ozzyl.com>.

## Configuration
Only set actual secrets in the ignored local .env or production secret manager.
- EMAIL_PROVIDER=smtp — default local QA through Mailpit, synthetic test messages only.
- SMTP_URL=smtp://127.0.0.1:55494
- SMTP_FROM=Ozzyl Local QA <no-reply@ozzyl.invalid>
- EMAIL_PROVIDER=resend — explicit opt-in for sending real transactional email.
- RESEND_API_KEY — secret, server-side only, NEVER use VITE_ prefix or commit to Git.
- RESEND_FROM=Ozzyl Billing <no-reply@ozzyl.com> — verified-domain sender.
- APP_ORIGIN — live public HTTPS URL in production.

src/config.ts loads .env via dotenv/config when running from the repo root. The original repo .env entry was normalized from an invalid label to RESEND_API_KEY without displaying the value, and file mode set to 0600.

## Implementation
src/mail.ts uses the official Resend Node SDK when EMAIL_PROVIDER=resend, and existing Nodemailer/SMTP for local QA. Identity emails are plain text; links carry short-lived single-use tokens in URL fragments. Each Resend request uses a deterministic SHA-256 idempotency key derived from purpose, recipient and token, so accidental duplicate retries do not create additional email. Avoid logging raw tokens or API responses.

## Verification
- npm run verify:release-local: TypeScript, real PostgreSQL unit/API tests, Chrome E2E through Mailpit, isolated PostgreSQL restore, production dependency audit.
- Additional mocked Resend unit test intercepts HTTP, validates sender, recipient, payload, authorization and idempotency, with no outbound calls.

## Remaining operational work
- **Real test-only smoke (2026-11-05): PASS.** The local stored API key was accepted by Resend for a synthetic message sent only to Resend's documented testing address delivered@resend.dev. No real recipient, customer information or identity token was used. This proves API acceptance for that request, not inbox delivery to actual customers.
- For a real inbox delivery test, obtain an explicitly approved recipient and verify inbox receipt separately. The current check used only the official synthetic recipient.
- Confirm least-privilege sending_access API key scoped to the verified domain.
- Verify SPF/DKIM/DMARC operational setup, bounce/complaint handling and production mail monitoring.
- Do not select EMAIL_PROVIDER=resend during synthetic Playwright signup testing. Run optional controlled smoke with RESEND_SMOKE_TEST=1 and DOTENV_CONFIG_PATH pointing to the private local .env, while setting RESEND_FROM to a verified-domain sender.
- Failed sends after DB commit leave pending account state. Existing verification resend and invitation resend cover retries.
- Automated billing email, receipts and marketing are outside this phase.

Official references:
https://github.com/resend/resend-node
https://resend.com/changelog/idempotency-keys
https://resend.com/changelog/sending-test-emails
