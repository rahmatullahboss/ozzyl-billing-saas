# POS V11-12 — Opening Balance account mapping and draft preflight

Date: 2026-12-04. Base Main: f8aaeb335204b582270b185eb55c4c84b3b28f27.
Scope: existing Owner G17 Chart of Accounts only; no new endpoint, DB table,
migration, ledger, opening import, or posting authorization.

- Reuse the existing authenticated chart GET. Only active, category-compatible
  accounts are offered; no guessed account-name mapping or automatically invented
  balancing equity. Account selection binds the observed revision.
- Ten source groups distinguish POS receivables, offline receivables, cash, bank,
  mobile, inventory, supplier payable, tax, other liabilities and equity.
  Multiple proposed evidence lines per group are supported. Unknown amounts
  are not zero; explicit zero still needs a proposed evidence reference.
- Integer poisha / BigInt conversion and debit/credit checks reject invalid
  amounts, aggregate overflow, missing groups, duplicate source-group evidence
  references, wrong sides and inactive/stale accounts. Evidence references are
  unverified user proposals, not signed proofs or authority to post.
- The Owner UI keeps only transient in-memory draft entries; shop changes and
  chart refreshes clear the draft. No localStorage, upload or financial API write.
  Do not enter personal data into evidence reference fields.
- Existing Chart account creation/editing still uses its existing endpoint.
  Financial permissions, G16 evidence, invoice/stock and migrations are unchanged.
  `canImportOpeningBalances=false`, `canPostJournal=false`, `evidenceVerified=false`
  even for a balanced and structurally complete draft.

## Local QA on pcare
- `node --import tsx --test tests/gl-opening-draft.test.ts tests/gl-opening-evidence.test.ts`:
  16/16 PASS (9 new tests, 7 existing evidence tests).
- `npm run typecheck`: PASS. `npx vite build`: PASS.
- `npx playwright test --config browser-tests/gl-chart.config.ts`: 3/3 PASS,
  390px, zero financial writes in draft, precise mismatch, shop isolation,
  existing chart create/edit and conflict denial.
- First attempted dependency path in archived checkout was unavailable; clean
  task checkout `npm ci --offline --ignore-scripts --no-audit --no-fund` PASS.
- Capacitor sync and portable-settings verification PASS; package preflight `PACKAGE_CONFIG_PASS`.
  Android debug QA versionCode 22, versionName `1.2.19-opening-draft-qa.20261204`, offline `:app:assembleDebug` BUILD SUCCESSFUL; SHA256 `c37a875f718e028178871cb0f05a2ca36c1b458d25f7a16fe07e04c629bc58a1`. Not an on-device, production-signed or Play release.
- No new migration or database mutation.

## Production Web rollout — executed and verified
- Reviewed source `f751f7aa851650cd542afb49ad24069f22fb4598` is on Main. Dockerfile.pilot build (including TypeScript, Vite and API esbuild) PASS, image `ozzyl-billing:v11-12-opening-draft-f751f7aa-20261204`; OCI revision matches source.
- Existing image-only guard reused via `scripts/v11-12-opening-draft-image-only-release.mjs` and `ops/releases/v11-12-opening-draft-f751f7aa.image.yml`. Previous image `ozzyl-billing:v11-11-opening-6290e06-20261204` preserved for rollback.
- Dry-run `V11_OPENING_DRAFT_IMAGE_DRY_RUN_PASS`: 239/239 immutable migration receipts, fresh paired recovery evidence, 21 existing Compose overlays, only app image change, app and PostgreSQL healthy.
- Deploy `V11_OPENING_DRAFT_IMAGE_RELEASE_PASS`: app healthy, PostgreSQL unchanged, 239/239 ledger, Storefront parity, anonymous Owner Chart 401, remaining Compose fields unchanged.
- Independent Docker inspect confirmed target image, exact OCI revision and healthy state. Repeated guard `V11_OPENING_DRAFT_IMAGE_ALREADY_LIVE_PASS`, productionChanged=false.
- Authenticated real merchant UAT and real external opening evidence reconciliation not performed. No financial writer, approval, import, ledger or period close activated.

## Development notes
- Local worktree exception: exact source and isolated runnable QA; the existing
  local primary checkout is archived Hono branch and shared worktrees are in use.
- Next: persistent tenant-authorized draft and independent evidence reconciliation,
  fiscal opening date validation, canonical posting and immutable reversal with
  exactly-once PG18 transaction tests. Do not equate draft with opening ledger.
