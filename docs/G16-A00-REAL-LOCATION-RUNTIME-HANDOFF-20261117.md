# G16 Real Multi-Branch / Warehouse Runtime — A00 Handoff (2026-11-17)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Task branch:** `task/g16-real-location-ledger-20261117`
**Based on canonical main:** `2125f37ee04dcc9035df50f6e5c63d7a7613cf54`
**Server worktree:** `/data/pos/ozzyl-g16-real-runtime-20261117`
**Authority:** **P0 RELEASE HOLD / DO NOT MERGE TO MAIN OR ACTIVATE PRODUCTION.**
**Migration:** SQL **UNNUMBERED**, proposed to A00 only. No production DB migration was made.

## What is implemented

- Shop-scoped branch identity, active status, composite tenant FKs, cashier grant/revoke and versioned immutable access history.
- Dedicated non-superuser G16 transaction executor (`G16_DATABASE_URL`), restricted permissions, shop-context FORCE RLS, session/membership and branch-grant locking through reviewed-candidate SECURITY DEFINER helpers. No broad `ozzyl_app` write access to new stock or grant tables.
- Location identity for SALEABLE/WAREHOUSE/QUARANTINE, nonnegative exact-base-unit `location_stock`, per-location reservation evidence target, immutable location stock events, event-replay claims and pessimistic/CAS transfer version checks.
- Extension to the **existing** `src/stock-repository.ts` canonical writer for location effects; no new independent second stock engine. Recognized lost stock uses the existing shop product balance and stock-movement provenance.
- Requested → owner-approved → partial dispatch → partial receipt, quarantine, documented lost, origin-directed return, **separate origin-verified physical return receipt** and owner shortage-reconciliation-required, plus pre-dispatch cancellation.
- In-transit forward **and reverse** stock never becomes saleable until the physical receipt; source branch is credited only after origin confirmation. Transfer operations do not book a sale, payment or settlement.
- Additive **nullable** branch/source provenance fields on issue invoices, lines, payments, handovers, refunds, partial returns, stock movements, shifts and cash drawer events. Existing historical data remains **UNATTRIBUTED**.
- Owner-only financial branch report SQL plus cashier branch stock/transfer summaries; report does **not** fabricate missing historic branch.
- Reused React Owner/Cashier Web UI and Capacitor-responsive workspace, behind `VITE_G16_BRANCH_UI_ENABLED=true`. Fastify G16 route registration behind independent `OZZYL_G16_RUNTIME_ENABLED=true`. Both **OFF by default**. Even enabling these flags does not switch shop stock authority.
- Owner physical-count evidence validation stages only **SHADOW** metadata; does not backfill/originate unknown stock, assign unproven reservations, or switch to ACTIVE.

## Runtime endpoints in scope (only registered when separately enabled)

`GET/POST /api/shops/:shopId/branches`
`PATCH /api/shops/:shopId/branches/:branchId`
`GET /api/shops/:shopId/branches/:branchId/access`
`PUT /api/shops/:shopId/branches/:branchId/grants/:userId`
`GET/POST /api/shops/:shopId/inventory-locations`
`GET /api/shops/:shopId/inventory-locations/:locationId/stock`
`POST /api/shops/:shopId/inventory-cutover/shadow`
`GET/POST /api/shops/:shopId/inventory-transfers`
`GET /api/shops/:shopId/inventory-transfers/:transferId`
`POST /api/shops/:shopId/inventory-transfers/:transferId/{approve,dispatch,receipts,return-receipts,cancel,reconcile}`
`GET /api/shops/:shopId/reports/branch-summary?branchId=<uuid>`

Request schema uses strict typed validation; write requests require idempotency key and latest revision. Shop-level identity and branch grants are checked inside the SQL transaction, never trusted from client payload.

## QA already executed on this *task worktree*

| Gate | Command / environment | Result |
| --- | --- | --- |
| TypeScript | `npm run typecheck` | PASS |
| Vite + Fastify build | `npm run build` | PASS (rerun after final edits) |
| Focused existing guards/app/native | `npx tsx --test tests/g16-branch-warehouse-contract.test.ts tests/g16-location-transfer-guards.test.ts tests/app-location.test.ts tests/native-api-bridge.test.ts` | **55/55 PASS** |
| PG18 runtime | `npx tsx scripts/g16-pg18-runtime-qa.ts` | **24/24 PASS** on 2026-11-18 isolated loopback PostgreSQL **18**, disposable `g16qa`, canonical **72** base migrations then unnumbered candidate; never production; includes grant GET owner-only, revision, cashier denial, cross-shop RLS and optional Electronics-trigger dependency guard |
| Chromium / React | `node scripts/g16-chromium-ui-qa.mjs` | **6/6 PASS** (2026-11-18), synthetic mocked server, desktop and Capacitor-sized viewport including automatic grant revision |
| Capacitor | `npm run mobile:android:sync` | PASS; Android assets generated in worktree only |
| Android JVM | `ANDROID_HOME=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./gradlew :app:testDebugUnitTest --tests com.ozzyl.billing.OzzylApiPolicyTest --no-daemon` (cwd android) | PASS |
| Android instrumentation | `npm run mobile:android:qa` | **BLOCKED** before instrumentation: emulator-5560 already has application versionCode 11; this worktree's debug APK versionCode 10 is rejected as downgrade. **Do not uninstall or overwrite another agent's emulator app**. |
| Package policy | `npm run mobile:android:release:preflight` | PASS |
| Clean patch | `git diff --check` | PASS |

PG18 test covers: FORCE RLS and dedicated executor rights, cross-shop identities, withheld cashier branch grants, grant/revoke immutable history and replay mismatch, unknown opening provenance rejection, disabled transfer before ACTIVE, legacy-stock fence, owner-only approval, negative/reserved dispatch protection, normal and concurrent dispatches, partial receipt, quarantine, separate reverse-transit and origin-confirmed return, over-receipt, revoked grant vs committed read race, lost stock/reconciliation, replay/rollback and unrelated LEGACY single-shop unchanged.

**Explicit exclusions:** test-only synthetic privileged A00 authority switch for exercising ACTIVE transfer paths; not a shop migration, not a production run. The schema is a candidate that A00 must reconcile to exact newer main. Chromium mocks API, so not end-to-end mobile login. No actual Android device installation or instrumentation pass. No production financial posting, no barcode hardware test.

## Critical unfinished P0 integration — **A00 must not certify or activate**

1. **Full source-stock cutover and proof:** all real stock-changing writers (sale/checkout, held-cart reservation, handover, partial delivery, purchase/GRN, void, return, supplier return, damage, cycle counts, pharmacy/batch, warranty/exchange if enabled) are **not** redirected through the location writer in this branch. The `g16_fence_legacy_stock` trigger intentionally rejects old catalog stock changes on ACTIVE shops. This makes cutover fail closed, not functionally complete. A00 owns full writer inventory; staged SHADOW evidence cannot become ACTIVE yet.
2. **Opening balances/reservations:** no verified default-location physical count is committed to production. `line_location_reservations` is a candidate target but **not backfilled**; invoice reservation origin cannot be inferred. Do not reallocate old invoices or pretend stock belongs to a branch.
3. **Branch-aware checkout/collections/cash:** origin selection and permission checks are **not yet wired into the existing sale, collection, refund, handover and cash-shift posting writers**. Nullable branch columns are proposals only; reports display real branch where populated but current writers do not populate them. Money/report parity, original timestamping and drawer attribution require next implementation.
4. **Real full checkout-vs-transfer race** has not been certified because existing checkout is deliberately fenced in ACTIVE. A concurrent **two-transfer** stock race and grant-revoke race were tested. Full adversarial checkout/transfer should be run after canonical writer cutover.
5. **Security/migration approval:** dedicated executor SQL, function `search_path`, owner-signed count digest, role grants, event uniqueness, immutable provenance and RLS require independent SQL review on A00's exact candidate main. A00 assigns migration numbers after conflict scan; this task must never choose them.
6. **API/UI:** synthetic Chromium tests passed; A00 needs real Fastify/Pg/React authenticated two-branch QA (Owner and Cashier), true per-branch stock/finance parity, and a separate Android emulator/version-compatible installation. Current Owner/Cashier workspace is preflight-level, not finished production UX.
7. **Grant administration finishing (2026-11-18):** Owner-only `GET /branches/:branchId/grants` returns tenant-scoped current and revoked grants with server-authoritative per-user revision. The React panel reads it automatically, disables unqualified submissions, and refreshes after every grant/revoke attempt. No manual revision entry or schema change. Isolated synthetic Chromium Owner/Cashier **6/6 PASS** (including expectedRevision=4 and idempotency); TypeScript and Web/API build PASS, existing 55/55 guards previously rerun PASS. Direct tenant-scoped PostgreSQL 18 grant read/permission/revision and optional serial-trigger guards are **24/24 PASS** on the standalone 72-migration task baseline (2026-11-18); authenticated real Fastify HTTP and two-branch end-to-end acceptance remain mandatory before activation.
8. **A00 Electronics/Serial compatibility (2026-11-18):** a disposable **87-existing-migration** combined A00 source review exposed an actual `42501 electronics_product_profiles` trigger dependency on G16's restricted stock writer. The unnumbered candidate now optionally grants column-only SELECT for `serial_tracking_enabled` and serial-unit `state` after verifying FORCE RLS; it does **not** grant serial numbers/keys, finance writes or broaden the ordinary app role. A00 combined PG18 **24/24 PASS** in [draft PR #102](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/102); independent G16 72-migration baseline also **24/24 PASS**. Neither authorizes production migration or serial multi-pack operations.
9. **Production release:** separate explicit A00 go decision, restore/backup/failback proof, aggregate stock reconciliation, live migration rehearsal, independent review, idempotency/ambiguous-commit simulation and manual physical UAT required.

## A00 authority checklist / activation block

1. Verify exact task SHA against latest main, existing PR #53/#70 guards, D01–D10, G16 predecessors and overlapping agent branches.
2. Approve/change the **unnumbered** schema after verifying all current columns/triggers and migration SHA ledger; use no guessed migration numbers. Restrict `G16_DATABASE_URL` to a separately provisioned non-superuser DB login; never give `ozzyl_app` the executor role.
3. Convert **all** canonical stock mutation paths and reservation/fulfillment source locations to one transactionally versioned location-ledger authority; ensure global shop aggregate is a verified projection only. Test physical count watermark/fence and unknown-provenance exception handling.
4. Wire independent branch issue, collection, refund, handover and shift events at their true event times. Do not rewrite historical original issue branch.
5. Run full dual-shop/dual-branch PG18 checkout/transfer/return/collection money-conservation suite, Chromium authenticated E2E, independent Android emulator and restore/failback drills.
6. Keep both flags OFF and mode LEGACY in all production shops until A00 has independently signed **GO**. After first ACTIVE transfer event, do not restore legacy stock writers without a forward ledger reconciliation.

**Handoff conclusion: P0 RELEASE HOLD.** The real transfer kernel is source-implemented and tested in isolation, but the mandatory live checkout/finance/cutover integrations remain unimplemented. No direct main merge or production activation is authorized.
