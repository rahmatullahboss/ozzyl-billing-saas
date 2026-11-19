# A00 G16 latest-parent reconciliation and selected P0 QA finishing — 2026-11-19

**Status: source/QA FINISHING COMPLETE, PRODUCTION RELEASE HOLD.**

## Verified exact ancestry / ownership

- Latest canonical A00 commerce review parent: `integration/a00-commerce-latest-parent-20261117` at `0bc93421728cafd78d4449123267ec1ba73d7455` (includes already-merged PR #106 serial/IMEI pack fail-closed guard).
- G16 original isolated A00 review: `integration/a00-g16-source-review-20261118` at `bed8fb10a7d1e85acddb7a7610d66129f9852fd8` (PR #102).
- Selected test-only evidence: immutable PR #104 `094e0a1ef45e1704368c89003a680f237743bb49:scripts/g16-pg18-runtime-qa.ts`; no PR #104 stock/serial implementation code cherry-picked.
- Current isolated server worktree: `/data/pos/ozzyl-a00-g16-current-reconcile-20261119`, review branch `integration/a00-g16-current-reconcile-20261119`.
- The G16/MUS implementation agent's existing `/data/pos/ozzyl-a00-g16-mus-p0-20261118` has **uncommitted** Serial/IMEI work. It was **not edited, reset, cleaned, staged or merged** here.

## Reconciliation performed

- An actual two-parent Git merge of the latest A00 commerce parent + PR #102 completed with **zero textual conflicts**; retained current A00 safety code, G10 evidence, EMI, G16 restricted branch routes and Owner/Cashier UI.
- Compared changed files, no additional second stock writer was created.
- Added ONLY PR #104's updated disposable **G16 PG18 test script** as QA finishing; it exercises G16 ACTIVE legacy physical-pack fail-closed and concurrent real legacy checkout vs G16 transfer conservation.
- The SQL `sql/candidates/g16_location_runtime_UNNUMBERED.sql` remains **UNNUMBERED, unregistered, unapplied to production**. Existing A00 migration files/manifests unchanged. G16 and pack feature flags default OFF, stock authority LEGACY.

## Tests executed on isolated combined A00/G16 source

- Dependency install: `npm ci --no-audit --no-fund --prefer-offline` PASS.
- Focused Node tests: `npx tsx --test tests/g16-branch-warehouse-contract.test.ts tests/g16-location-transfer-guards.test.ts tests/app-location.test.ts tests/native-api-bridge.test.ts tests/mus03-transaction-adapters.test.ts tests/electronics-serial-domain.test.ts` **75/75 PASS**.
- Strict TypeScript `npm run typecheck`: PASS.
- Web/Vite + Fastify/API `npm run build`: PASS, only existing non-fatal bundle-size warnings.
- React/Chromium synthetic Owner/Cashier UI: `node scripts/g16-chromium-ui-qa.mjs` **6/6 PASS**; mocked HTTP, not a live authenticated multi-branch acceptance.
- Disposable real PostgreSQL 18: `npx tsx scripts/g16-pg18-runtime-qa.ts`: **26/26 PASS**, 87 registered A00 candidate migrations applied only inside fresh temporary `g16qa` database plus unnumbered G16 SQL, dedicated non-superuser executor, FORCE RLS, grant/revoke, transfers, legacy-shop parity, optional Electronics reader column-only access. Two additional tests assert G16 ACTIVE pack writer rejection and real checkout stock engine rejected against warehouse dispatch without stock inflation. A **rejected** checkout is not a successful location-aware checkout.
- The originally reconciled test script had **24/24 PASS** before the two selected PR #104 scenarios.
- `git diff --check`: PASS.
- Disposable test Docker containers must be removed after use; no external or production DB accessed.

## Outstanding P0 implementation owned by separate agents

1. G16 one canonical writer for successful branch/location-aware checkout, reservation origin, purchase/GRN, handover, returns/refunds, cycle count, pharmacy/warranty serial, stock cutover provenance and branch-wise finance. Preserve original invoice history and integer money; no parallel engine.
2. Physical MUS Carton→Box→Piece serial/IMEI per-base-unit ownership and custody for receiving, pack opening/repack, exact sale, partial handover, return/refund, warranty. Existing unsupported operations must continue failing closed.
3. Independent exact combined-SHA security, stock and finance certification; real authenticated Fastify+PG18+React/Capacitor multi-branch acceptance; all-installation migration/checksum audit and operator release gate; Android/physical scanner/thermal printer where materially required.

**Do not merge main, register/apply any SQL on production, enable flags, deploy or claim full release until all P0 gates close.** Keep PR #102 and the active PR #104 implementation writer isolated; this finishing candidate is a separate draft review for A00.
