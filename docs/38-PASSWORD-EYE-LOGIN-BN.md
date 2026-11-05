# Ozzyl Billing SaaS — Login Password Visibility (2026-11-05)

## Scope
- Existing Fastify + React/Vite public SaaS; no new app or backend migration.
- **Only authentication UI**. The concurrent Super Admin/SaaS Control Panel agent remains fully independent.
- Components: `web/PasswordField.tsx`, `web/password-field.css`, `web/SecureAuth.tsx`.

## Behavior
- Eye/EyeOff button toggles a password field between concealed and visible.
- No password value, authentication payload, endpoint, validation, identity token, or session management is changed.
- Toggle is `type=button`, keyboard accessible, has changing accessible label and `aria-pressed`.
- Primary and confirmation fields toggle independently on signup, invitation, and password reset.
- Switching auth modes remounts the field with concealed default.
- Minimum touch target is 44×44px, with the landing page's green focus style.

## Verification
- `npm run build`: PASS (TypeScript, Vite, Fastify).
- `npm test`: 15/15.
- `npm run test:e2e`: 14/14 across existing auth, signup, billing, platform and printing flows plus two new password-eye tests.
- `npm run restore:qa`: PASS (20 local PostgreSQL restore metrics, forced RLS).
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.
- Chrome screenshots: `test-results/password-eye-login-desktop.png` and `test-results/password-eye-login-mobile.png`.
- Browser regression explicitly checks type mask/visibility, unchanged value, keyboard Enter, mobile width and independent confirmation toggle.

## Release safety
Isolated feature branch, no changes to platform authorization or privileged operator grants. Merge/deploy status must be recorded only after verified operations.
