# Ozzyl Billing — Linux Local CI Runbook (2026-12-01)

## উদ্দেশ্য ও সীমা

Owner-এর 2026-12-01 নির্দেশ অনুযায়ী Ozzyl Billing POS-এর build, test, PostgreSQL 18 rehearsal এবং browser QA dedicated Linux server-এ চলবে। GitHub Actions/hosted CI বন্ধ থাকবে। এই runbook শুধু `rahmatullahboss/ozzyl-billing-saas` repository-এর জন্য; Scalius, multi-vendor বা HMS-এর জন্য নয়।

## কেন আগের CI guard আটকে দিচ্ছিল

Linux server-এর hostname `pcare`; generic environment variable `CI=1` সেট আছে, কিন্তু `GITHUB_ACTIONS` ও `CODESPACES` সেট নেই। পুরোনো local-only guard যেকোনো `CI=1`-কেই hosted CI ধরে test বন্ধ করত।

সমাধান হিসেবে `scripts/local-ci.mjs` তৈরি করা হয়েছে। এটি generic CI flag নিজে থেকে অন্ধভাবে সরায় না। আগে Linux hostname, repository identity/origin, hosted-runner markers, database override variables, Docker এবং নির্দিষ্ট loopback PostgreSQL 18 QA container যাচাই করে। সব যাচাই PASS হলে শুধু child test process-এর environment থেকে generic `CI` সরায়। GitHub Actions/Codespaces বা অন্য hosted-runner marker থাকলে launcher থেমে যায়। Existing test guards রাখা হয়েছে।

**কখনো নিজে হাতে `unset CI` করে test চালাবেন না।** `npm run ci:local`-ই একমাত্র অনুমোদিত entrypoint।

## Verified server/repository baseline

- Host: `pcare`, Linux x86_64.
- Repository: private `rahmatullahboss/ozzyl-billing-saas`.
- Active candidate worktree: `/data/pos/a00-pg248-security-fix-20261201`.
- Candidate branch: `task/a00-pg248-security-fix-20261201`.
- Candidate HEAD at initial inspection: `4cc98c3b416b01d5d3398983d368c3fd467bc596`.
- Remote Main at initial inspection: `5e42f9ee353a39eb68c119e91d8b1381dfb44c38`; candidate was 25 commits ahead and 0 behind.
- Existing remote candidate ref `origin/task/a00-pg248-final-acceptance-20261130` pointed to the same initial HEAD. The local branch name differs; exact-SHA A00 acceptance requires a matching pushed ref for the current branch.
- Five pre-existing uncommitted paths were found and preserved at start: `browser-tests/agent-a-mixed-tracked.spec.ts`, `package-lock.json`, `scripts/agent6-final-migrator-pg18-qa.mjs`, `scripts/verify-browser.mjs`, and `tests/android-historical-receipt-pg18.test.ts`. They must not be discarded or overwritten.
- Dedicated local QA DB service: container `ozzyl-billing-local-postgres-1`, image `postgres:18`, Compose project `ozzyl-billing-local`, loopback-only port `127.0.0.1:55492`.
- The shared default database `ozzyl_billing` contains 100 normalized SKU duplicate groups and 100 excess rows (normalized SKU `water`). Migration 028 correctly refuses to create its per-shop case/space-insensitive unique index on that existing data. No duplicate rows were deleted or modified. The migration runner wraps the complete migration set in one transaction; after the failed preflight, readback still showed 23 ledger entries through `027_tracked_partial_return_events.sql`, confirming rollback.
- GitHub Actions is already disabled according to the repository's existing README/repository-settings record. No `.github/workflows` files were found on the inspected candidate or `origin/main`; the candidate SHA had no workflow runs or status checks. Do not add or re-enable workflows.

These are initial inspection facts, not a claim that the current candidate has passed all tests. Re-run `npm run ci:local:preflight` for the live host/worktree state.

## Commands

Run from the root of the active POS candidate worktree:

```bash
npm run ci:local:preflight
npm run ci:local
npm run ci:local:status
```

- `ci:local:preflight`: read-only host, repo, Docker and local QA DB check.
- `ci:local`: starts one detached, fail-fast local test run and returns a run ID.
- `ci:local:status`: prints the latest run's machine-readable state and last log lines. Run it repeatedly while the suite is active.

Artifacts are written to ignored `logs/local-ci/<runId>/state.json` and `run.log`, outside Playwright's destructively cleaned output directory. State updates use atomic rename. Historical `test-results/local-ci/` receipts may have been deleted by a nested Playwright invocation; do not treat a missing receipt as PASS. State records host, candidate SHA/branch, dirty filenames, QA container identity, the unique disposable DB name and cleanup result, each step's PASS/FAIL/SKIP and timestamps. It does not store environment values, DB credentials or secrets. Only one active local CI run is allowed to avoid shared DB/port collisions.

## Full local CI stages

The launcher runs the following in order and stops at the first failed command:

1. `npm ci` — reproduce exact locked dependencies in this worktree.
2. The outer Local CI runner creates a fresh `ozzyl_r08_qa_<16 hex>` database owned by `ozzyl_owner`, after checking PostgreSQL server version 18 and refusing name reuse.
3. `npm run verify:local` — run schema preflight/migrations, typecheck, full backend integration, operations tests, Vite/Fastify build and the complete Playwright browser suite against that same run-scoped database.
4. In `finally`, the outer runner drops only that exact run-scoped database and records cleanup PASS/FAIL.
3. `npm run test:pharmacy:source`.
4. `npm run test:pharmacy:medex`.
5. `npm audit --omit=dev --audit-level=high` — runs from the local npm CLI against registry advisory metadata.
6. `npm run mobile:android:release:preflight` — source/package security checks.
7. Android emulator instrumentation runs only if the specifically approved `emulator-5560` is connected; otherwise it is explicitly SKIP.
8. The A00 PG247/PG248 integrated PostgreSQL 18 acceptance runs only if the candidate is clean, the pushed branch ref equals local HEAD, and the candidate includes the current `origin/main`. If any exact-SHA condition is unmet, it is SKIP; the runner never weakens SHA/branch/clean-worktree checks.

### Disposable PostgreSQL/Auth integration harness

- `npm test` routes to `npm run test:retail:qa`, which runs `scripts/verify-retail-qa.ts`.
- Under the approved `npm run ci:local` path, the outer Local CI runner creates one unique run-scoped PostgreSQL 18 database and passes its app/owner URLs to the complete verification process. The `verify:retail:qa.ts` harness detects reuse only when `OZZYL_LOCAL_CI=1`, `OZZYL_LOCAL_CI_HOST=pcare`, Linux hostname is `pcare`, a run ID is present, and the DB name exactly matches `ozzyl_r08_qa_<16 hex>`. It never treats the shared `ozzyl_billing` database as the Local CI target.
- Inside that outer DB, the harness creates temporary restricted Cash Refund, Auth Control and Auth Session login roles and passes their credentials only to child test processes. It runs `qa:prepare`, migration idempotency, all `tests/*.test.ts` serially with the required integration markers/ports, and `scripts/verify-retail-restore.ts`; it drops the temporary login roles in `finally`. The outer Local CI runner drops the DB only after backend tests, build and all browser E2E batches finish (or fail).
- Outside Local CI, the harness retains its standalone mode: it reads the approved default local connection only as a template, creates its own unique DB and drops it with the temporary roles in `finally`.
- This harness supplies `OZZYL_INTEGRATION_QA`, `OZZYL_R09_INTEGRATION`, `ORDER_AGENT01_QA_PORT`, `AUTH_CONTROL_DATABASE_URL`, `AUTH_SESSION_DATABASE_URL` and the restricted refund executor URL. This is why raw `tsx --test tests/*.test.ts` must not be used as the full integration gate.
- Do **not** run standalone `npm run qa:prepare` or `npm run restore:qa` against the shared default `ozzyl_billing` database. The shared DB intentionally remains untouched; Local CI and standalone integration harnesses operate only on disposable databases.
- The first raw run exposed five missing-harness prerequisites: historical receipt QA opt-in, Order Credit's local PG18 port, and restricted Auth Control writer configuration in API, staff-restore and stock tests. Those setup requirements now run through the isolated harness without weakening application permissions.

The A00 exact-SHA runner accepts explicit `A00_PG247_PG248_EXPECTED_BRANCH` and `A00_PG247_PG248_REMOTE_REF` values while retaining exact HEAD, clean tree, pushed-ref and Main-ancestry checks.

## What local CI does not certify

- CP88's protected R2 GET/decrypt/restore, private-media parity, measured RPO/RTO and failback require protected operator configuration and remain a separate recovery gate. The local CI runner does not read or write R2.
- A2/A6 independent reviewer acceptance cannot be self-certified by the implementation runner. Existing reviewer HOLD/NO-GO findings remain open until independent exact-SHA review.
- Android physical-device, scanner/printer and merchant UAT remain separate. A missing emulator is a recorded SKIP, not PASS.
- Owner signing material, historical evidence recovery, seven historical semantic-equivalence findings, SQL admission and actual Production SQL authorization remain separate gates.
- A local CI PASS does not authorize Main merge, migration admission, Production database mutation, deployment or enabling feature flags.

## Safety rules

- Never point a test at Production, Cloudflare, a merchant database or real customer data.
- Never pass external DB URLs or PostgreSQL connection overrides into this runner.
- Never stop, prune, delete or repurpose other Docker containers to free resources. The launcher uses the named local QA container and each test's own disposable containers.
- Do not run `docker system prune`, manually back up Production, run CP88 against R2, or change scheduled backup/watchdog jobs as part of local CI.
- Keep the existing five dirty paths intact until each diff has been reviewed and its owner-approved disposition recorded.
- Do not modify the archived root checkout `/data/pos/ozzyl-billing-saas` or sibling POS, Scalius, HMS or multi-vendor repositories while working in this candidate worktree.

## Current acceptance disposition

The first local attempt ran migration preflight against shared `ozzyl_billing` and was correctly blocked by Migration 028 because the existing synthetic QA DB contains 100 normalized duplicate `water` SKU groups/100 excess rows. The migration transaction rolled back; no base-database rows were changed. A separate fresh-database rehearsal applied all 87 migrations and passed schema permissions plus 10 forced-RLS checks. The first raw Node test attempt exposed five missing integration-harness prerequisites (historical receipt opt-in, Order Credit PG18 port, and restricted Auth Control writer setup in three tests), not five confirmed product regressions. A later full run passed the backend integration through the first five of 72 browser batches, then stopped because the authenticated OCR browser spec hard-coded `/ozzyl_billing`. Both its browser spec and Fastify harness now accept only the exact run-scoped DB pattern, correct app/owner roles, loopback PostgreSQL 18 and explicit test opt-in. The current corrected run is `2026-12-01T09-12-18-084Z-892953`, using `ozzyl_r08_qa_17fdecc08dba51b8`; 87/87 migrations and schema permissions/10 forced-RLS checks have passed. Backend integration/restore completed: 1,698 tests, 1,663 PASS, 0 FAIL, 35 SKIP. Operations suite also completed 18/18 PASS. `npm run build` is running; browser E2E (72 isolated batches), pharmacy source/MedEx, dependency audit and Android preflight remain pending. No full-suite PASS is claimed yet. Exact-SHA A00 acceptance remains deferred until preserved changes and runner/docs changes are reviewed, committed on the task branch and pushed to a matching branch ref. No Main merge or Production deployment is authorized by this local CI setup.
