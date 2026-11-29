# A00 — Current Main final software gate delta (2026-11-29)

**Repo:** `rahmatullahboss/ozzyl-billing-saas`

**Exactly tested application SHA:** `41c318ade4f84894dd54f41f8f8e325c68b3e2ba`. GitHub `origin/main` and QA HEAD were equal and clean. This report itself is docs-only, not a new application implementation SHA.

**User authorization:** Standing approval to update existing `billing.ozzyl.com` in place, not an instruction to create a new installation or request generic deployment approval again. Release SQL admission and independent/physical acceptance remain separately required.

## Newly reproduced current-Main QA

| Command | Result | Truthful scope |
|---|---|---|
| `npx playwright test --config browser-tests/g16-pharmacy-whole-lot.config.ts` | **2/2 PASS** (9.8s) | Chrome with mocked HTTP provider responses; mobile whole-lot batch dispatch/accept/return and quarantine/physical-evidence UI; not actual server-based stock posting |
| `npm run test:pharmacy:source` | **49/49 PASS, 0 skip** | Pharmacy source contracts, original batch provenance, FEFO, custody/security |
| `npm run test:ops` | **18/18 PASS, 0 skip** | Backup/watchdog/status/retention and operational source contracts |
| `npm run typecheck` | **PASS** | `tsc --noEmit` |
| `npm run build` | **PASS** | Vite web and esbuild Fastify server/migrator; nonfatal chunk/annotation warnings |
| `npm run release:v1:backup:check` | **PASS** | Existing *read-only* encrypted R2 DB/private-media paired isolated-restore markers; 31 successful markers; latest UTC **2026-11-29T03:25:02.072Z**; one active media reference; did not generate redundant backup |
| `/opt/android-sdk/platform-tools/adb devices -l` | **No physical devices attached** | No physical Android 10 scanner/thermal-printer acceptance claim |

The historical Agent5 2026-11-25 independent report had **two G16 Pharmacy whole-lot Chromium FAIL**. On current Main those exact two named tests now **2/2 PASS** without application code or fixture changes, so the historical failure is **stale for the current UI source**. This new A00 source check does **not** substitute for Agent5's independent actual backend + browser retest on final frozen SHA. A6 should independently verify or reuse the evidence, labeling it mocked browser route tests.

## What actually prevents qualified release

`npm run release:v1:admission:check` reports an immutable **87 registered + 145 review-only SQL** candidate, technical reconciliation PASS and installation inventory complete, but `admission:A00_G11_246_OWNER_AND_INDEPENDENT_REVIEW_HOLD` and `productionSqlAuthorized:false`.

`npm run release:v1:live-lineage:check` reports actual canonical sole Production ledger **72** matching the pinned raw hash, and **four unresolved release gates**: 145 proposals not admitted, final independent whole-V1 certification missing, physical Android merchant hardware acceptance missing, and final qualified exact-SHA release signoff pending. These flags are **hardcoded fail-closed** by current review scripts and *cannot* legitimately be cleared just by user consent, by a synthetic test or by changing a JSON boolean.

**Production:** Docker image `ozzyl-billing:candidate-31d8e757` remained healthy. GitHub Main current `41c318ad` is **not** live. Even 87 currently registered SQL include missing 073–101, and the most recent G11 marketing Owner scope application code uses a view from registered SQL 100. Deploying current Main without migrations can yield runtime failure.

## Required role-separated handoff

- **A1 SQL engineering:** stage full additive, immutable 72→232 forward source with exact order/hash/authority; hand off to independent SQL reviewer. No Production SQL until admission.
- **A2 independent reviewer:** verify all relevant Finance/G11/G16/Pharmacy final effective writers and forward SQL, actual original negative tests, privileges/tenant RLS, restoration and checksum pins against immutable final candidate. Explicit PASS/FAIL/HOLD, not a self-signature.
- **A4 merchant hardware:** physically witnessed Android10 scanner/USB/BT POS58/POS80 + signed release; if device absent report BLOCKED, not emulated PASS.
- **A6 independent whole-V1:** certify all 12 categories against final source after A1/A2 and A3 business QA; classify source tests vs mocked Chromium vs disposable actual Fastify/PG18 vs merchant UAT separately.
- **A00 integration:** single owner, freeze source SHA, reconcile latest code/review/backup/media/rollback, qualify and update **existing** Docker/PG18 in place; verify live version, health, signup, RBAC, tenant isolation, invoice, and rollback evidence. No separate database/server/DNS cutover.

**Current determination:** Software-focused evidence advanced and backup freshness PASS, but **qualified Production deployment is still HOLD**. No live SQL writes, Docker swaps or messaging/provider activation occurred in this work.
