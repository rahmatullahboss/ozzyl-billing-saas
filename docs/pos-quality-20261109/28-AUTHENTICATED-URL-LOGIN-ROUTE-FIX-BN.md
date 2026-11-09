# Ozzyl Billing — Authenticated URL /login stale pathname fix

**Date:** 2026-11-09 (Asia/Dhaka). **Scope:** React browser location/history and routing tests only. No database migration, stock/invoice/discount/payment calculation or authentication/session backend changes.

## Symptom and verified root cause

A merchant opened `billing.ozzyl.com/login`, successfully signed in and used the full cashier page, but the browser address continued showing `/login`. The prior client had `setView('billing')` and other React state transitions without any `pushState` or authenticated URL sync (only explicit logout set `/login`). It was a frontend URL/state mismatch, **not** evidence that the merchant was unauthenticated or that billing failed.

## Implementation

- Added a narrow explicit `/app/<view>` mapping for authenticated screens, including billing, dashboard, reports, customer management, stock, settings and platform admin. No IDs, sensitive session or cart data in URLs.
- Successful login, signup email verification, Google login and session restoration now canonicalize the URL (e.g. `/app/billing`) with `history.replaceState` so the stale `/login` URL disappears without an extra browser-history entry.
- User navigation to another app view uses `history.pushState` and React state changes in one handler. The `popstate` listener restores the appropriate view when using browser Back/Forward; hard refresh and direct deep links restore the authorized page via the existing Fastify SPA fallback.
- Role guard is applied when reading or navigating to deep links: owner-only pages cannot be shown to cashier roles; platform-only view remains platform-admin-only. This does not replace or relax existing per-API permission/RLS enforcement.
- Logged-out users opening an `/app/*` link see the login form rather than an unprotected public landing page. Explicit logout still sets `/login` and clears the session.
- Existing token hashes for email verification, password reset, invitation and account reactivation remain processed by their original auth flows.

## QA evidence

- Two routing unit tests check every canonical path and role constraints: **2 PASS**.
- Full isolated Node/PostgreSQL suite: **155 PASS / 0 FAIL / 28 SKIP**; TypeScript and production build PASS.
- Private media API/RLS tests **5 PASS / 0 FAIL**; Ops safety **18 PASS / 0 FAIL**; production dependency audit **0 vulnerabilities**.
- Playwright Chrome: **21/21 batches PASS** across **41 browser spec files**, each with a fresh isolated, subsequently removed PostgreSQL QA database.
- New routing browser regression confirms authenticated `/app/billing`, dashboard `/app/dashboard`, reload stays on the requested page, browser Back restores the previous view, revisiting `/login` while authenticated canonicalizes to billing and logout returns to `/login`. Logged-out direct `/app/billing` shows login.
- The subscription browser regression was updated for intentional route retention: reloading `/app/settings` stays in Settings rather than silently reverting to Billing. Explicit navigation to Billing still correctly disables sales for expired or disabled subscriptions and allows active ones.
- Synthetic test accounts and temporary DBs only; no production merchant data was mutated by tests.

## Release gate

Before deploy: non-force integration to current GitHub `main`, disk and Docker Compose validation, independent encrypted R2 PostgreSQL+private-media backup/restore with active media metadata reconciliation. Build and recreate only Billing app container. Check app/database/tunnel health, deployed routing bundle, `/api/ready`, private media 401 and another independent DB+media backup/restore. Do not claim deployment based only on this source note.
