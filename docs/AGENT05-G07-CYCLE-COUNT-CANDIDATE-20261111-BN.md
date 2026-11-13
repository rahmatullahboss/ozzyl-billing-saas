# Agent 05 — G07 Cycle Count candidate (2026-11-11)

Status: TASK-BRANCH SOURCE IMPLEMENTED; ISOLATED PG18 + BROWSER QA PASS; NOT MAIN / NOT LIVE. This supersedes the earlier "G07 phase-0 only" note in AGENT05-G02-G07-G08-CATALOG-INVENTORY-HANDOFF-20261111-BN.md for this branch only.

## Identity
- Base main: 627fd769ecb8ea3c61c8daa5fb00175e4c4591f0.
- Latest reconciled remote main: 886f41279ab866875d4c3dc660b9c1116183f802 (I18N responsive QA, task-branch merge only). Post-merge G07+G08 combined PG18 3/3 PASS and G08 browser 2/2 PASS; full-system serial release remains HOLD.
- Isolated branch: task/agent05-g02-g07-g08-20261111.
- **A00 retains migration reservation, final merge and release authority.**
- No numbered migration registered; 056–058 Dealer and 059 Consent candidates require A00 collision-safe reconciliation.
- Forward-only, unnumbered, intentionally unregistered SQL proposal: docs/agent05-candidates/g07_cycle_count_unnumbered.sql. No historical SQL rewritten.

## Implementation
- Reuses existing catalog_products canonical base quantity, stock_movements CORRECTION kind, Fastify sessions, owner/subscription authorization, scopedTx, audit_events, idempotency_keys and ProductCatalog, not a second checkout/stock/AP engine.
- Candidate schema: per-product stock_revision incremented on physical/reserved/tracking UPDATE, preventing sale+return ABA; tenant-scoped immutable inventory_cycle_counts; FORCE RLS, composite tenant product/movement FKs, restrictive SELECT/INSERT + resolution-column UPDATE grants, terminal status transition guard and verified movement evidence parity.
- API: GET snapshot and bounded count list; POST count submission with observed system quantity/reserved/stock_revision and counted unit snapshot (no immediate physical effect); OWNER approve/reject atomically. Approval locks count/product and active owner, rechecks revision/availability and posts a single existing CORRECTION stock movement plus audit. Double action/replay is safe; stale count, unauthorized cashier, cross-shop count and below-reserved count are rejected.
- Web: web/retail/StockCycleCounts.tsx, lazy reuse in web/StoreTools.tsx. Physical/reserved/available are separately visible, pending approval is explicit and counted discrepancies require a reason. Same React UI is shared with Android.
- **Default OFF**: backend requires ENABLE_G07_CYCLE_COUNT=true and Web/Android bundle requires VITE_ENABLE_G07_CYCLE_COUNT=true. A00 must only enable both after migration/recovery approval. A hidden button is not proof of a deployed feature.
- Existing OWNER ordinary manual CORRECTION endpoint is unchanged. A00 must decide whether broader policy requires every future correction to use formal Cycle Count; changing this is outside Agent05 G07 candidate.
- G08 size/color variant now has its own default-OFF, unnumbered schema/API/React candidate on this task branch (see AGENT05-G08-PRODUCT-VARIANTS-CANDIDATE-20261111-BN.md); neither G07 nor G08 is merged or live. G01/G05 source preserved.

## Fresh test evidence — actual PostgreSQL 18.6
1. npx tsx scripts/agent05-cycle-count-pg-qa.ts: PASS; creates and drops random localhost DB. Canonical migrator applied 51, replay applied zero/51 skipped; manually applied unnumbered candidate SQL WITHOUT changing schema_migrations. One integration test PASS with two-shop RLS, OWNER/CASHIER, immutable audit/replay, exact variance, negative and reserved guards, ABA revision and actual simultaneous count approval/stock adjustment.
2. npx tsx scripts/agent05-cycle-count-browser-qa.ts: PASS; isolated Chrome + PG18, owner signup, tracked CSV product, counted submission/PENDING, approval, updated stock, 390px and 320px dialog acceptance. No physical hardware test.
3. npm run typecheck and npm run build: PASS (Vite emitted existing advisory chunk warnings).
4. npx tsx scripts/agent05-inventory-pg-qa.ts: PASS, 7 focused suites/36 tests; supplier purchase/paid return, CSV import, G02 exact pack/receipt, G07/G08 pure contracts, migration apply/replay.
5. Previous browser regression 9 spec PASS, Cash Shift E2E one FAIL outside this module. Full serial regression timed out after 110s child timeout. Neither is certified as full-suite PASS.

## A00 release HOLD gates
- Reserve unique forward-only migration number and review SQL (new shop+movement index lock cost), checksum-locked ordered chain, restored production-copy RLS/privileges/replay, then approved production recovery gate.
- Test every stock writer (sale, receipt, reservation, handover, void, refund, damage, manual adjustment, CSV) triggers the revision; preserve no-negative and reserved <= physical invariants.
- Independently QA current combined SHA and full tests in bounded batches; coordinate Finance Cash Shift browser failure; perform actual scanner/printer and Android hardware UAT.
- Only then enable backend and frontend flags together and release; Android signed bundle needs its own version and device test.
- No main merge, production migration/deploy, R2 mutation, merchant stock/payment write or Android release performed by Agent05.

## Post-main reconciliation — task branch only
- Refetched origin/main 6755a5f5 and non-force **merged it into this task branch**, preserving I18N translation calls in web/StoreTools.tsx and the G07 conditional button. This is **not** a main integration. Task merge commit 0a9cdec; a later scoped browser-selector fix accommodates Bengali numeral ১ from the merged localization.
- After that task-only reconciliation: G07 PG18 1/1 PASS; G07 Chrome 1/1 PASS including 320/390px; G02/G01/G05 + pure G07/G08 seven suites 36/36 PASS; combined Web/API build PASS and TypeScript PASS. Real production schema was never touched.
- Translation owner must review the new G07 modal's Bengali-only strings against BN/EN I18N before enablement; do not modify global locale provider from Agent05. A00 must resolve this last-mile gate and rerun English browser as well.
- The new G07 candidate also verifies movement reason truncation to 300 Unicode code points without changing immutable full variance reason in count evidence; PG integration passed this edge.
- The previously observed Cash Shift E2E issue and full serial timeout remain distinct unresolved combined-release gates.
- **2026-11-12 latest:** G07 history now supports tenant-scoped per-product microsecond-precision cursor paging and complete BN/EN UI, including English stock units. Actual PostgreSQL18 pagination/ABA and Chromium mobile/English E2E PASS. See `docs/AGENT05-G07-HISTORY-I18N-MIGRATION-A00-HANDOFF-20261112-BN.md` for selective A00 integration and current 064/065 namespace HOLD.
- Follow-up: scripts/agent05-combined-inventory-pg-qa.ts applied G07+G08 unnumbered SQL together ONLY in disposable PostgreSQL18.6, ran 3/3 native integration suites PASS, and verified G08 variant child physical count -> OWNER approve -> ordinary POS sale and void -> stock_revision changed exactly with stale approval blocked. All 51 canonical migration ledger entries were unchanged. Large-catalog G08 seek pagination also passed 121-group (including long Bengali names) / 1508-variant native and two Chromium E2E tests.
