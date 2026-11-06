# Ozzyl Billing — Compact Dashboard and Dedicated Account Settings
Date: 2026-11-06

## User-requested behaviour
Remove two full-width banners (subscription status and login/account method) from the merchant dashboard and standard pages. Show a small, always-clickable subscription status shortcut inside the dashboard header. Put the full subscription details and password/Google account methods on a dedicated Settings screen.

## Implementation
- `main.tsx`: new authenticated `settings` view available to owner and cashier, desktop sidebar and mobile menu; normal dashboard and other views no longer render the two global panels.
- `SaaSDashboard.tsx`: compact subscription button appears alongside New Bill; opens Settings with a single click.
- `SubscriptionNotice.tsx`: full details and contact CTA unchanged in Settings, plus compact minute-refreshing shortcut reflecting trial remaining days, ongoing mode, urgent, expired or disabled status.
- `AccountSettings.tsx`: dedicated headings for subscription status, Google/password login and (owner-only) bill/print settings shortcut.
- `AccountSecurity.tsx`: secure account identity actions visible directly on Settings without an extra collapsed panel; existing server endpoints and verified-email password-reset flow unchanged.
- `MobileAppNavigation.tsx`: Settings available to owner and cashier from the mobile drawer.
- For blocked/expired subscriptions the existing prominent billing warning remains on the Billing screen, so the reason for checkout lock and admin contact stays visible. Active trial banners do not occupy billing/dashboard page space.
- After linking Google on Settings, session refresh preserves Settings instead of navigating the user back to Billing.
- No billing/subscription database, business logic, tenant security, password verification, audit, accounting or payment changes.

## Tests
- Owner dashboard: compact shortcut is visible without full banners and navigates to Settings.
- Settings: subscription countdown and contacts, account email, password status and Google connection status, owner link to invoice design.
- Mobile: drawer Settings entry, responsive width / no horizontal overflow.
- Expired/disabled: blocked checkout plus contact and detail in Settings.
- Ongoing: no blocked billing warning, and full status in Settings.
- Regression: account login, public signup, invoice, owner dashboard, native PostgreSQL QA, backup/restore.

## Deployment
Standing release safety rules: commit on isolated branch, test and non-force merge to clean main, push GitHub, fresh encrypted R2 production backup with download checksum and isolated PostgreSQL restore before app-only Docker deployment, health/public smoke checks, post-deploy R2 restore. No production schema change.
