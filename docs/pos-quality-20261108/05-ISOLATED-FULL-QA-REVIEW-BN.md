# Ozzyl Billing — POS Integrated QA Sign-off (2026-11-08)

Status: **SOURCE QA PASS / PRODUCTION NO-GO**. Work retained on task/pos-hold-recall-20261108. Baseline verified origin/main: 0d6344f6051e7b8977584d8d394cd1bd2436147c. Code test checkpoint: 0c6ba0c.

## Implemented
- Barcode and quick-add tracked stock aggregate; reserved quantity removed from sellable stock. Server-side transactional stock remains canonical.
- Committed bill receipt GET failure: acknowledge saved invoice, retry GET without another POST. Unknown POST outcome retains original idempotency key and blocks new bill/reset.
- In-tab temporary Hold/Recall for at most five drafts, explicit nonpersistent/nonreservable disclosure, no silent overwrite of another draft.
- Held customer/private shop draft state cleared on identity switch, role downgrade, membership loss or session failure, and stale financial request may not be inherited by a new account.
- Customer, Reports, Expenses, Delivery, Product/Branding and Owner Dashboard routes lazy-loaded; main minified Vite JS about 660 kB before vs 502 kB after (~24% smaller); measured bundle size, not field p95 performance.
- No database schema migration or finance ledger/server mutation. Dealer Program untouched.

## Verified local test results
1. POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts — PASS, fresh randomized disposable PostgreSQL on loopback 55492; canonical migration/permissions/10 FORCE RLS preflight; TypeScript, stock 7/7, operations 18/18, Vite+API build.
2. npx tsx scripts/verify-retail-qa.ts — PASS, PostgreSQL backend 155 PASS / 0 FAIL / 4 environment-gated SKIP, migrations twice, local synthetic restored snapshot 28 tables / 22 forced RLS.
3. POS_RELEASE_STAGE=browser with E2E batch 1, 2–3, 4–5, 6–7, 8–9, 10–11, 12–13, 14–15 and 16 — ALL 16/16 batches PASS, containing 31 browser spec files, using actual Fastify/Chrome with ephemeral PostgreSQL. Each run passes migration/role preflight.
4. node --test scripts/verify-pos-hold-mocked-browser.mjs — PASS in-tab hold, no creation of bill, restoring without overwriting, cross-account draft clearing.
5. node --test scripts/verify-pos-wave1-mocked-browser.mjs — 2/2 PASS: stock limit, committed receipt GET-only retry, unknown commit same idempotency key.
6. npm run restore:qa — PASS in local synthetic test environment (source/restore row hashes matched; not production/offsite).
7. npm audit --omit=dev --audit-level=high — 0 local production dependency vulnerabilities.
8. Historical default qa:prepare on preexisting shared local DB had a handover_read permission drift. It was NOT modified. New isolated source QA instead accepts only the already-approved temporary ozzyl_r08_qa_ plus 16 lowercase hex database naming contract, restricted to local owner/app roles on 127.0.0.1:55492.
9. A raw canonical verify:release-local on the old shared QA DB remains unqualified. The isolated source checks above do NOT claim production release certification.

## Release boundary
Source branch reviewed and QA-supported. Production deployment blocked until fresh encrypted R2 DB AND media backup, checksum and independent restore on authorized production-copy, exact finance/return history and least-privilege role checks, physical printer/scanner UAT where required, and deployment + postdeployment signup/login/tenant checks. Never claim it live before actual evidence.

## Workspace policy
Owner's 2026-11-08 GitHub-first/local-only QA policy applies. This batch exceptionally reused an existing bounded local test checkout for intertwined frontend changes. Do not stage or delete generated docs/visual-evidence images, the node_modules symlink, or other agent work. No GitHub Actions or external remote test runner.
