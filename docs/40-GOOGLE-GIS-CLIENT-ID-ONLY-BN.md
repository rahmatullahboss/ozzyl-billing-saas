# Ozzyl Billing — Google Identity Services (GIS) without Client Secret

## What is implemented

- Google's Web Client ID is the only OAuth client configuration required. Uses Google Identity Services browser SDK and server-side verification of a signed Google ID token with `google-auth-library`. No OAuth Client Secret, access token, Gmail scope, or Google API permission.
- Super Admin → Google Sign In config stores the public Web Client ID in `platform_settings.google_client_id`, with audit, reason, idempotency and admin-only permission. Empty value disables the Google button.
- Public Login/Signup pages show the official Google button only if configured. On first Google signup the user supplies the shop name and inherits the active trial duration.
- Google `sub` is the durable identity key. The system never automatically links an existing account by matching email. Existing owners/cashiers must first log in with their current method and explicitly connect their Google account in Account Security. Standalone Platform Admin identities are intentionally excluded from Google login/linking.
- Token signature/issuer/audience/expiration are checked by Google's verifier. Email verification, `nonce` and single-use nonce evidence are checked server-side. A verified Gmail (or correctly hosted workspace address) is provisioned without extra Ozzyl verification; untrusted third-party domain requires Ozzyl email verification as well.
- Google-only users may later set a password by using the Ozzyl password-reset email link (Argon2id) and may then use either Google or email/password. Password reset invalidates previous Ozzyl sessions and is single-use.
- Google credentials, token and nonce never appear in logs, URLs or persistence as plaintext. Only SHA-256 nonce hashes and Google subject references are stored.
- Local QA: PostgreSQL isolated migrations, role isolation, 18 unit/API tests, 3 ops tests, Google UI/hand-off tests, restore verification covering 30 metrics including Google identities, Google client setting, audit and nonces.

## Owner's remaining Google Cloud step

1. <https://console.cloud.google.com/auth/clients> → create/select a project, configure Google Auth Platform branding/audience and create an OAuth **Web application** client.
2. Authorized JavaScript origins: `https://billing.ozzyl.com`. No redirect URI is required for the GIS JavaScript callback/token-posting flow. If your consent screen is in Testing, only listed test accounts can sign in; set the appropriate publishing status when ready.
3. Copy **Client ID** (not Client Secret) → Ozzyl Billing → SaaS Super Admin → Google দিয়ে Login / Signup → configure → save with reason and confirmation.
4. Google Login then appears on public Login/Signup pages. Test with a real Google account. The source code and backend are ready but successful live Google token acceptance still depends on a real configured Google client.
5. If you want to disable Google temporarily, clear the Client ID in Super Admin. Existing password logins remain valid.

## Security/operational notes

- This is authentication, **not** Gmail or Drive access. Google authentication does not collect payment.
- An existing account with the same email is not automatically linked; avoiding takeover matters more than friction.
- The provider is optional; the existing email-password, invitation, reset and Platform Admin flows remain.
- Additive migration `009_google_identity.sql` introduces `google_identities`, `google_auth_nonces`, `platform_google_config_audit`, and `platform_settings.google_client_id`. No change to tenant financial tables.
- The stored Client ID is public configuration, not a secret. Never store/ask for a Google Client Secret in this workflow.
