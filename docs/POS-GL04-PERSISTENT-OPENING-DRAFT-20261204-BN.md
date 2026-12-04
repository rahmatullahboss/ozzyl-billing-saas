# GL-04 — persistent opening balance draft (2026-12-04)

Base Main `a42dc4d9a0f198bddcee217fc95305e7a51105ac`. Scope: existing G17 owner Chart of Accounts and transient Opening Balance draft only.

## Implemented
- Forward-only GL254 `sql/254_gl_opening_draft_persistence_only.sql`: one draft per shop; FORCE RLS and no direct generic app table rights. Original GL252 signed owner session proof reused in GET/PUT. Stores date, observed fiscal revision, validated JSONB lines, CAS revision, authenticated updating actor and timestamps. No journal, balance, import or verification flag.
- Exact account UUID/revision/category/active validation inside PostgreSQL, shop scope, normal-side checks, integer poisha, aggregate bounds and duplicate reference denial. Account/fiscal row locks until commit. Exact create retry, concurrent updates with stale conflict. Opening date must be the configured fiscal-year first day and not future (Dhaka). Incomplete sets of valid lines may be saved; unknown amounts are never inferred as zero. External evidence references remain proposals; no independent evidence review or posting authority exists.
- Existing `src/retail/gl-chart-routes.ts`: authenticated Owner GET/PUT accounting/opening-draft, no-store, rate limits, strict payload, SQL second-layer proof, current chart preflight and fiscal staleness indicator. Import/posting/evidence verified flags always false.
- Existing Web/Capacitor Opening Draft component reuses exact preflight; explicit save/reload, shop-specific persisted state, fiscal date, partial draft support and canonical revision/payload proof required before Saved. Clear removes unsaved fields only, not server record. No actual financial source writes.
- Android versionCode 23 for next internal QA package; no signed distribution claim.

## Local evidence on pcare
- `node --import tsx --test tests/gl-chart-pg.integration.test.ts tests/gl-opening-draft.test.ts tests/gl-opening-evidence.test.ts tests/migration-manifest.test.ts` — **22/22 PASS, 0 SKIP**. Exact 252/253/254 SQL in isolated PG18 fixture, HTTP Owner/Cashier/anonymous/cross-shop, stale fiscal/account/draft revision, concurrent CAS, date boundary, duplicate/overflow, forged bearer, no direct app table rights. No merchant data written.
- `npx playwright test --config browser-tests/gl-chart.config.ts` — **4/4 PASS**, 390px, existing chart/preflight plus persistent draft reload, conflict and HTTP 200 missing proof, shop isolation.
- `npm run typecheck` — PASS after UI changes.
- Existing guarded owner-socket migration pattern reused in `scripts/gl04-gl254-owner-socket-admission.mjs`. Dry run `GL254_ADMISSION_DRY_RUN_PASS`: immutable prior 239/239 receipts, healthy current app/PG, existing paired recovery marker fresh, target 240. SQL SHA256 `fdb9f00766a80a35234e25f6dd4230372533b32dee4d9004904bbecc9e17cb38`. Dry run made no production change.

## Remaining
Independent evidence reconciliation and review audit, actual opening posting and immutable reversal with balanced once-only journal remain separate work. No signed Android distribution or real merchant UAT asserted. ## Production release — verified

- Feature source `f5f8b64878bf0e6dfae64bdbc343c4d7f9a88d40` pushed non-force to Main. Dockerfile.pilot build including TypeScript, Vite and API esbuild PASS; image `ozzyl-billing:gl04-opening-f5f8b648-20261204`, OCI revision exact. Existing large-chunk warnings remain non-blocking.
- `GL04_OPENING_DRAFT_IMAGE_PRE_ADMISSION_PASS`: previous 239 receipts, 22 Compose files, only app image diff, existing encrypted paired recovery evidence fresh, app/PG healthy.
- `GL254_ADMISSION_PASS`: exact forward-only SQL hash above; 240 receipts, table empty at admission, FORCE RLS, generic app direct table access denied, no financial posting, same PostgreSQL container. No sample merchant financial data written.
- `GL04_OPENING_DRAFT_IMAGE_DRY_RUN_PASS` then `GL04_OPENING_DRAFT_IMAGE_RELEASE_PASS`: image-only rollout, 240 ledger, same PostgreSQL container, all other Compose fields unchanged, public Storefront parity and unauthenticated opening draft route HTTP 401.
- Independent Docker inspect: source f5f8b648, target image healthy. `SOURCE_LEDGER_MATCH` 240/240, zero unknown/mismatch/pending. Repeat deploy `GL04_OPENING_DRAFT_IMAGE_ALREADY_LIVE_PASS`, productionChanged=false.
- Reuse existing owner socket migration guard and image-only release workflow; exact scripts `scripts/gl04-gl254-owner-socket-admission.mjs`, `scripts/gl04-opening-draft-image-only-release.mjs`; canonical override `ops/releases/gl04-opening-f5f8b648.image.yml` copied byte-identical to stable `/data/pos/ozzyl-gl04-opening-f5f8b648-release.yml` outside task worktree. Prior app image preserved for rollback; additive GL254 remains installed. No external evidence verified, no opening posted, no authenticated merchant live write performed.
