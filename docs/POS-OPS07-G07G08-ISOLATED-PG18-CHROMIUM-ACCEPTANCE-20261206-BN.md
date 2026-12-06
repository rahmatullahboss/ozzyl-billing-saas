# OPS-07 — G07/G08 combined PostgreSQL18 + Chromium acceptance (2026-12-06)

**Source baseline at test start:** `713f02067aa75d9049d4eaa66a36bce5a595e715`, plus the seven QA-only changed source/test paths in this task branch. **Scope:** local acceptance and safer disposable QA configuration only; **not** production feature activation, schema release, or signed Android/merchant device UAT.

## Why the old shared QA setup failed

The first attempted `scripts/agent05-combined-inventory-pg-qa.ts` execution on shared localhost PostgreSQL18 port `55492` failed during 259-migration replay with `A00_PHARMACY_PRIVATE_ROLE_ALREADY_EXISTS`. The current immutable `sql/221_agent6_forward_a00_pharmacy_claim_provenance_writer_successor.sql` creates a private NOLOGIN PostgreSQL **cluster-global** role and intentionally rejects a preexisting copy. Running a second fresh database on the same shared PG cluster is therefore not equivalent to a fresh PostgreSQL cluster. This is **QA-environment collision**, not evidence of a Production regression. No PostgreSQL role, canonical SQL, migration checksum, Production database, or private-role safety check was changed or bypassed.

The existing test runners were minimally extended to support `AGENT05_DISPOSABLE_PG18=YES` with **only** an exact, locally created, ephemeral `postgres:18-alpine` Docker identity `ozzyl-ops07-g07g08-pg18-qa`, matching disposable QA label `com.ozzyl.disposable-qa=ops07-g07g08`, **127.0.0.1:55498** mapping and random `ozzyl_r08_qa_<16 hex>` database. Default `55492` acceptance and nonproduction checks remain unchanged. Both tests and browser owner-session helpers permit the dedicated port **only** with that explicit flag. This does not grant new application/Production access or activate any merchant setting.

## Executed targeted QA (real PG18.6, non-production)

| Target | Verified result |
|---|---|
| Fresh isolated cluster / canonical migration application | **PASS**, `MIGRATION_PASS applied=259, skipped=0, ledgerEntries=259` |
| Immutable migration replay on the same temporary QA database | **PASS**, `applied=0, skipped=259` |
| `tests/stock-cycle-api.test.ts` | **1/1 PASS** — two-tenant denial, Owner, exact stock count, approval, replay, revision ABA and rejection |
| `tests/product-variant-api.test.ts` | **1/1 PASS** — variant grouping/SKU/stock, checkout and void, tenant isolation, concurrent uniqueness |
| `tests/agent05-combined-cycle-variant-pg.test.ts` | **1/1 PASS** — variant stock count/checkout share canonical revision |
| `tests/agent05-g07-g08-receiving-race-pg.test.ts` | **1/1 PASS** — supplier receiving, pending count invalidation, concurrent approval, idempotency and original sale/void |
| Fresh isolated cluster after first cluster stopped; Chromium `browser-tests/product-variant-manager.spec.ts` | **1/1 PASS**, authenticated Owner Variant Manager and independent SKU/barcode/checkout |
| Chromium `browser-tests/product-variant-pagination.spec.ts` | **1/1 PASS**, parent/child pagination |
| Chromium `browser-tests/stock-cycle-count.spec.ts` | **1/1 PASS**, pending/approval/history pagination, BN/EN copy, 390px/320px layout |
| `npm run typecheck` | **PASS**, zero TypeScript error |
| Refusal of mismatched QA port when dedicated mode requested | **FAIL-CLOSED PASS** — runner refused port 55492 while `AGENT05_DISPOSABLE_PG18=YES` |
| QA lifecycle | Temporary `ozzyl_r08_qa_%` databases removed by runners; dedicated Docker cluster stopped and removed, port 55498 free |

**Combined scope:** **4/4 real PostgreSQL/Fastify suites + 3/3 Chromium tests PASS**. All 259 canonical migrations installed and replay-checked in each fresh QA cluster. The isolated QA-only `ENABLE_G07_CYCLE_COUNT`, `ENABLE_G08_PRODUCT_VARIANTS` and corresponding `VITE_ENABLE_*` flags were enabled only for these tests. No newly opened merchant account or actual physical scanner/printer/Capacitor installation was part of this proof.

## Source/coordination review

- Changed **QA-only**: `scripts/agent05-combined-inventory-pg-qa.ts`, `scripts/agent05-variant-browser-qa.ts`, `browser-tests/helpers/disposable-owner-session.ts`, and the four G07/G08 integration test files. The existing canonical source, SQL, routes, stock writers, app UI, migrations, Auth/Dealer role grants, and accounting implementation were **not** changed by this task.
- The peer GL05U source commits after test-start baseline changed Return/GL reporting files, docs, and release manifests; they did **not** edit any G07/G08 tested route/harness/stock-count/variant paths. Local tests are accurately tied to the above G07/G08 source baseline, **not** relabeled as a full suite on unrelated peer GL05U release SHAs. Reconcile latest Main before merging.
- Previous isolated G07/G08 evidence was older and did not prove the full modern 259-migration source stack. This targeted pass is new evidence; no whole-project CI, six-shard/Android build or irrelevant backup drill was run.

## Activation boundary and follow-up

**Do not mark G07/G08 Production LIVE simply because engineering QA passes.** At the earlier 2026-12-06 live container inspection, `ENABLE_G07_CYCLE_COUNT` and `ENABLE_G08_PRODUCT_VARIANTS` were **not set**; `src/app.ts` mounts these routes only on explicit `true`, and `web/StoreTools.tsx` has corresponding Vite gates. A global activation would affect every merchant, so this audit neither turns on Production flags nor changes tenant entitlements. The remaining issue [#28](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/28) is owner-controlled Production/merchant activation and authenticated live workflow observation; specialist hardware/Android and broader Coupon/Storefront/Warranty gates remain separate [#25](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/25).

This report is evidence for OPS-07 and OPS-04 in the **single canonical** [Master Tracker](POS-MASTER-TRACKER-BN.md). It is not a second status tracker or a claim of real merchant cash, financial posting, provider settlement, security certification, Android signature or physical inventory count.
