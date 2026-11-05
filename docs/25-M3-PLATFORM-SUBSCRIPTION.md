# M3 — Minimal manual SaaS subscription control (local QA)

**Date:** 2026-11-05
**Branch:** feat/m3-platform-subscription
**Product scope:** Billing-only. No inventory.
**Status:** Developed and tested in isolated local QA; no production deployment or real SaaS billing.

## Delivered
- Additive sql/002_platform.sql: explicit platform_admins allowlist and platform_subscription_audit with unique shop+request key; database app role can read platform grants but not create them
- GET /api/me now includes isPlatformAdmin based on a live server-side database authorization check
- GET /api/platform/shops lists a maximum 100 shops' name/owner email/expiry/status, not merchant bill or revenue content
- GET /api/platform/shops/:shopId/subscription/history returns up to 100 audited subscription changes
- POST /api/platform/shops/:shopId/subscription/extend takes 1–365 days, minimum 8-char reason, mandatory Idempotency-Key and a restricted platform admin session; extension uses row locks and one ACID transaction including audit
- Replaying an approved request returns the prior expiry without adding days; different payload under the same key returns 409, including concurrent requests
- UI page "SaaS Super Admin" only appears for explicitly granted platform admin; user may manually extend expiry with reason
- Local operator-only grant script (scripts/grant-platform-admin.ts). It requires an existing account, an explicit environment opt-in and an approval reason; production grants deliberately blocked pending identity verification/MFA
- Restore drill checks platform admin grant count, subscription audit count and renewal checksum as well as financial records
- Real PostgreSQL integration tests cover owner-without-platform grant denied, platform grant activation, shop listing without merchant totals, unauthorized manual renewal denied, subscription expiry block, idempotent renewal and resume billing
- Real Chrome browser test covers menu hidden before grant, server-side 403, operator local QA grant, admin UI, manually adding ten days and viewing audit history

## Tested local workflow
1. Owner signs up only in local synthetic QA, logs in and has no platform privileges.
2. Operator (not browser) grants platform permission to a synthetic account using database-owner rights.
3. Admin reloads; platform menu appears; admin extends a shop's expiry by N days with a reason.
4. HTTP/API and RLS assertions confirm ordinary owner/cashier cannot use platform API or read another tenant's invoices.
5. The exact same renewal request (and concurrent retries) extends only once, and one history row is recorded.
6. A formerly expired shop may post again after authorized renewal.
7. Independent local database restore preserves the audit.

## Operator-grant command (LOCAL QA only)
The source must already contain a verified-out-of-band synthetic user account. On a controlled local shell, configure the dedicated owner database connection securely, set OZZYL_ALLOW_PLATFORM_GRANT=1 and run:
npm run platform:grant -- email@example.invalid "Approved QA operator grant"
Do not place owner DB credentials in frontend, shell history, Git, logs or shared chats. The command refuses production until verified identity/MFA is designed.

## Limitations and NO-GO for public production
- No validated payment settlement, gateway, invoice for SaaS fees, tax/accounting for subscriptions or automatic renewal. "Renewal" here is strictly a manual audit-controlled duration extension.
- No MFA, verified invitation/password setup, password recovery, production-ready multi-tenant support roles, signed email verification, notification system or independent platform security assessment.
- Local rate limiting is per API process; distributed rate limiting and edge abuse controls not configured.
- Shop list limited to 100 recent entries; full pagination/search not implemented.
- No immutable separate control-plane DB credentials, full subscription plan pricing, feature entitlements or coupon/proration model yet.
- Physical thermal printer compatibility, offsite encrypted recovery, regulatory check and pilot UAT remain.
- Production is NOT deployed. GitHub Actions remains disabled and GitHub is source backup only.

## Recommended next stage
M4 should prioritize secure onboarding/email verification and invitation/password setup, platform MFA, verified subscription payment policy, physical printer UAT and encrypted offsite backups. Keep V1 billing-only.
