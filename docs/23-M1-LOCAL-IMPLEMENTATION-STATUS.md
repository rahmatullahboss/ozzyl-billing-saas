# 23 — M1 first local implementation checkpoint

**Date:** 2026-11-05
**Branch:** feat/m1-billing-local (local branch, not a GitHub PR)
**Scope:** Billing-only MVP slice, no inventory.
**Production:** NOT deployed. **Local:** PostgreSQL 18 container isolated in docker compose project ozzyl-billing-local with loopback-only port 55492.

## Code added
- package.json, npm lockfile, tsconfig, Vite/React web UI with Bangla mobile layout, 80mm browser receipt CSS
- Fastify API with signup/login/logout, role membership, staff creation/disable backend, server-side authorization
- PostgreSQL SQL migration using forced row-level security and explicit non-owner app role grants
- exact integer-poisha calculation, 3-place decimal quantity, transactional invoice/lines/tender, counter and idempotency
- limited own-today cashier summary, owner date range/by-employee/by-payment reports, immutable-posted bill with owner-only void
- unit and real PostgreSQL integration tests with cross-tenant/role, concurrency replays, CSRF, session logout, subscription expiry, and staff revocation

## Locally verified BEFORE local main integration
Command: npm run verify:local
Result: TypeScript PASS, 5/5 tests PASS, Vite build PASS. API tests use real PostgreSQL 18 via node-postgres, not mocks.
Command: npm run db:migrate
Result: schema migration PASS, forced RLS policies applied. The test code runs a fresh synthetic owner A, owner B and cashiers on each invocation; only fake data.

## Caution / remaining blockers
This is an actual runnable codebase but a **LOCAL QA pilot only**:
- Email verification / account invitation flow not production-ready; local sign-up is explicitly disabled when NODE_ENV=production.
- No password-reset/MFA/login rate limits or full independent security audit yet.
- No full SaaS Super Admin subscription dashboard yet; trial state enforced through shop.active_until but plan/renewal management is not exposed.
- No physical 58/80mm printer test; CSS currently targets 80mm only and browser print dialog.
- No browser automated E2E with Chromium yet. Unit/API/DB test and front-end compilation are not equivalent to end-user browser acceptance.
- No independent encrypted backup/restore drill, SMTP integration, production infrastructure, compliance approval or production release.
- Staff creation takes a local QA initial password; real email invitation/password setup must replace it.
- Transactional owner void exists but dedicated financial reversal ledger is deferred; current reports exclude VOIDED invoices.
- No due ledger, expense/profit accounting, CSV export, payment verification, stock/product/inventory, multi-branch.
- Multi-tenant staff membership user linking and onboarding email policy require deliberate phase planning.
- Existing NexoPOS and its Git repo, data and deployment untouched.

## Starting locally
1. Check Docker and Node.js: currently Node 22, npm 10, PostgreSQL 18 image available.
2. Set local *nonproduction* owner password and run: docker compose -f compose.dev.yml up -d postgres.
3. Install dependencies with npm ci, configure DB URLs from a secure local environment (defaults in config.ts are exclusively disposable QA credentials).
4. npm run db:migrate
5. Terminal A: npm run dev:api
6. Terminal B: npm run dev:web
7. Browse http://127.0.0.1:5175 on the local machine and create 2 synthetic shops; never use real customers while local signup lacks verification.
8. npm run verify:local.

## Next narrow milestone M2
Independent browser test, staff-level direct API abuse tests, 80mm actual printer test, exports and owner billing view polish, safe onboarding/email verification, pilot backup/restore. Do NOT add inventory.
