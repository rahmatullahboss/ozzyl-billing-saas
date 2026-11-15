# MUS-QA Independent Security & Regression Review — 2026-11-15

**Decision: RELEASE HOLD.** Independent QA author; no merge, deploy, live SQL, GitHub Actions, prod modification or production-code edits.

## Source identity and limitations
- Repository: `rahmatullahboss/ozzyl-billing-saas`
- Verified `origin/main`: `a32fa4781cf326df990640a14c8e385f0897c852`
- A00 integration snapshot reviewed: `e2c6bb20fd8948849755b756157a5644623e614d` (at review; it may advance independently)
- Foundation branch: `f19ec8f8767645dc481276794d9c5df4859f94eb`
- Tested foundation source was copied from `c7a51b84a96db702f09e4b08f8826d3dfad57522` into a local isolated directory; the later foundation commits only add documentation. A00 integration changes inspected relative to main consisted of the same pure files/tests plus documentation. **This is not an execution of the future integrated runtime SHA.**
- Independent QA-only test commit: `581c2e0fe38d530eea6eb12992c073c05a4d9fe5`, `tests/mus-qa-independent.test.ts` on `task/mus-qa-independent-20261115`.
- Baseline checkout for selected unchanged regression files: `/data/pos/ozzyl-auto-backup-policy-20261115`, HEAD `b9e999a7657c2dee8281d1a82fe4a713bd851d58`; current main adds unrelated REA project-config/docs. Tests were local only.

## Commands and test evidence
1. `/data/pos/ozzyl-billing-saas/node_modules/.bin/tsx --test tests/selling-units.test.ts tests/physical-pack-allocations.test.ts tests/mixed-bundle-quote.test.ts` with cwd `/data/pos/ozzyl-unit-selling-qa-20261115`: **12 PASS / 0 FAIL**.
2. `/data/pos/ozzyl-billing-saas/node_modules/.bin/tsx --test mus-qa-independent-20261115.test.ts` with cwd `/data/pos` and imports pointed at identical local pure helper source: **8 PASS / 0 FAIL**.
3. `/data/pos/ozzyl-billing-saas/node_modules/.bin/tsc --noEmit --module nodenext --moduleResolution nodenext --target es2022 --strict --skipLibCheck --types node --typeRoots /data/pos/ozzyl-billing-saas/node_modules/@types mus-qa-independent-20261115.test.ts` with cwd `/data/pos`: **PASS, exit 0**.
4. `/data/pos/ozzyl-billing-saas/node_modules/.bin/tsx --test tests/weighted-units.test.ts tests/purchase-pack-conversion.test.ts tests/purchase-receiving-quantity.test.ts tests/barcode-capture.test.ts tests/order-stock-engine.test.ts tests/tracked-order-print-history.test.ts tests/g11-coupon-quote.test.ts tests/return-stock-summary.test.ts` with cwd `/data/pos/ozzyl-auto-backup-policy-20261115`: **54 PASS / 0 FAIL** on unchanged legacy modules.
5. Broader initial legacy command with `tests/receipt-cut.test.ts` and `tests/dealer-cp66-commission-preview.test.ts` yielded **54 PASS / 2 test-file loader FAIL**, respectively `ERR_MODULE_NOT_FOUND: react` and `ERR_MODULE_NOT_FOUND: zod` in this partial checkout. No test assertions executed in those files. Do not interpret the two failures as proved runtime bugs or as PASS.
6. A new adversarial test initially expected the wholesale-threshold error for 4.999 boxes, but that input represents fractional canonical base units and correctly fails earlier. The test was corrected to 4.5 boxes (integral base units), rerun and passed; no application assertion or source was relaxed.

## PASS / FAIL / HOLD matrix

| Area | Result | Evidence / blocker |
|---|---|---|
| Exact multi-level unit conversion, legacy unit factor, malformed decimal rejection | **PASS (pure)** | Existing 12 + independent 8 tests |
| Unit retail vs wholesale price, threshold, fail-closed caller authorization | **PASS (pure)** | Pure functions; real authenticated role-bound transaction **HOLD** |
| Money BigInt/half-up and bounded integer base stock | **PASS (pure)** | Property sweep; not live discount/commission settlement |
| Box opened/repacked without creating physical stock, reservation ambiguity denied | **PASS (pure)** | Local arithmetic plans; no actual row lock/SQL |
| Mixed-bundle shared product totals/recipe, overflow and fractional rejection | **PASS (pure)** | Local planning and sorted totals; no actual atomic event |
| Existing purchase UOM, weighted selling, scanner HID, return summary | **PASS (baseline only)** | Selected 54 local regression assertions |
| Existing tracked stock, historical receipt quantity and coupon quote | **PASS (baseline only)** | Selected 54 assertions; no MUS invoice snapshots yet |
| Full server checkout, client cannot alter selected factor/price/wholesale | **HOLD** | No MUS authenticated route/writer in reviewed A00 diff |
| New tenant profile API, per-shop barcode collision and revoked membership | **HOLD** | No catalog/API wiring or migrated profile rows |
| PG18 FORCE RLS, app-role grants, cross-tenant, concurrent POST and rollback | **HOLD — NOT RUN** | No MUS tables/migrations to test; do not reuse old PG18 evidence as new-table certification |
| Credit reservation, partial handover, refund/replay, COGS/tax/discount/commission under MUS | **HOLD** | Pure calculations only; no integrated invoice/stock writer |
| Sealed allocation event persistence, bundle component snapshots, concurrent stock writers | **HOLD** | No new SQL or transactional component posting |
| Supplier pack snapshots, pharmacy FEFO/batches, scale/weighted embedded barcodes | **HOLD** | No MUS-04 runtime integration |
| Forward-only 087–091, checksum, replay, populated-data upgrade | **HOLD — NOT RUN** | Migration numbers merely reserved by A00; no SQL implemented |
| Browser unit-select/scanner/print and Capacitor Android printing | **HOLD — NOT RUN** | No new UI/native logic in reviewed diff |
| Full TypeScript/build/PG database upgrade | **HOLD — NOT RUN** | Requires exact future combined source and disposable PG18 |

**Critical point:** `e2c6bb2` contains foundation + A00 contract/ownership/migration reservation documentation; comparison against `main` has no `src/app.ts`, `src/stock.ts`, `web/BillingWorkspace.tsx`, numbered SQL or new runtime integration. Contributor task branches existed but their reviewed diffs were identical to A00's foundation/contract or empty relative to main. Their presence is not evidence of completed implementation.

## Release-gating defects / evidence requests to A00 and owners
1. **MUS-01**: implement scoped catalog profiles, immutable versioned prices, default backfill, cross-shop barcode conflict handling; supply role/RLS and populated upgrade test.
2. **MUS-02A**: demonstrate transaction-time authoritative price/factor/wholesale validation, immutable invoice snapshots, actual single-stock movement, deterministic lock order, duplicate/uncertain COMMIT replay, tracked partial handover and returns.
3. **MUS-02B**: prove scanning two codes for same product chooses different UOMs; preserve quantity selection, historical reprint and legacy print behavior on Web and Android adapter.
4. **MUS-03**: prove sealed allocation + physical stock conservation in actual PG transaction, stock locks while concurrent sale/repack/returns, bundle all-or-nothing component posting and refund.
5. **MUS-04**: prove exact weighted input, invalid checksum/scale-price rejection, supplier-factor immutability, pharmacy batch/expiry/FEFO.
6. **A00**: reserve/create forward-only SQL only after main collision review; run PG18 adversarial positive/negative, FORCE RLS/least privilege, parallel checkout, migration apply + replay + populated-data proof on **exact integrated SHA**. Check shared Web/Capacitor/browser printing, and only then contemplate live release. Never interpret this source-only QA as final integrated certification.

**Recommendation to A00: HOLD.** Independent pure arithmetic and unchanged legacy regression are green; actual feature integration and PostgreSQL/security/financial/concurrency certification are not yet available. No production activation or deployment is authorized by this report.
