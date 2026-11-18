# A00 PR95 serial-refund finishing — isolated Chromium QA (2026-11-18)

**Scope:** Review and narrowly fix the source of draft PR #95, from exact original PR head `02ed2773017bb2dae21257525f13d1218734f01e`. This is a stacked review candidate, **not an A00/main release approval**.

## Changes
- Keep ordinary refund **fail closed** while original invoice serial evidence is pending or unavailable.
- Preserve the **serial evidence error** across reason/reference edits; previously the shared generic error was cleared by `resetKey()`, leaving a disabled submit button without explanation after HTTP 503.
- Reconcile the existing refund/partial-return Chromium fixture's outdated Bengali strings, accessible locators, and specific financial alerts without weakening the requested money, credit, replay, permission or stock assertions.
- Allow the Playwright fixture's loopback dev-server port to be overridden with `A02_REFUND_QA_PORT`, while retaining its original default 5187, so independent QA does not hijack another agent's server.

## Execution on isolated server worktree
- `npm ci --no-audit --no-fund --prefer-offline`: **PASS**.
- `npm run typecheck`: **PASS**.
- `git diff --check`: **PASS**.
- `A02_REFUND_QA_PORT=5287 npx playwright test -c browser-tests/refund-playwright.config.ts`: **24 PASS, 0 FAIL, 0 SKIP**, Chromium via Playwright. Two runs after finishing were 24/24 (first used a temporary standalone config; second used this committed port-override config).
- Covers ordinary serial pending/503 refusal (no financial POST), uncertain-commit same key, inconsistent 2xx, owner/cashier permissions, full/partial returns, no-restock damaged items, quote forgery/stale snapshot and 320/390px layouts.

## Explicit remaining RELEASE HOLD
- This is a **mocked browser fixture**, not authenticated real Fastify/PostgreSQL 18 merchant E2E or hardware UAT.
- G16 active stock cutover, MUS × Serial multi-pack interoperability, all-installation migration ledgers, real scanners/thermal printers, independent owner/security certification and production restore/failback proof remain outside this change.
- No live DB migration, production app deployment, payment posting or branch feature activation occurred.
- Merge only through **A00 review of the stacked exact-source SHA**, never directly to production main from this worktree.
