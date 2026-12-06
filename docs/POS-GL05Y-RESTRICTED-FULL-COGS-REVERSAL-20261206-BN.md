# GL-05Y — Source-locked full physical COGS reversal (restricted SQL274)

**Date:** 2026-12-06. **Accountable workstream:** GL-05 finance/source. **Base Main:** `c1d5067f759c56dce15333bc157fae9697d05981`. **Source image SHA:** `719db31a0e0aea75a00308a666d8d94bed834058`.

## Implemented

Forward-only `sql/274_gl_full_immediate_cogs_reversal_restricted.sql` creates `g17_post_full_immediate_cogs_reversal_engine(shop,refund_id)`, and changes **no merchant rows on migration**. Its execution is **REVOKED from PUBLIC and ozzyl_app**. No HTTP endpoint, normal app route or automatic posting is enabled.

The protected owner-scope writer reuses the existing GL257 immutable balanced `JOURNAL_REVERSAL` format, GL262 original invoice journal, GL263 posted payment, GL264 authentic full refund dual-journal replay and GL269 original physical COGS journal. It verifies current authorized Owner session, source-scoped shop/RLS and immutable journal audit, acquires an invoice-scoped advisory lock, and requires an already-booked full money refund before attempting COGS reversal. It **does not create or infer any refund money posting**.

Physical eligibility is intentionally narrow: **one full legacy immediate non-tracked PCS return**, one original SALE movement plus one exact **REFUND** movement per original invoice line, exact original piece quantity, source cost, asset before/after, return identity, approved-opening provenance, and recomputed byte-identical `GL_DB_ORIGINAL_COGS_V1` digest. Intermediate product stock mutations, mixed documents, missing proof, G16 ACTIVE location authority, pharmacy batch, serial, delayed/tracked/partial and non-restocked returns are rejected. Only an **entire original COGS journal** may be reversed. A partial return cannot use this full journal reversal.

The new journal uses original historical account snapshots with opposite debit/credit sides, the original COGS receipt digest and `reverses_id`, DB-calculated receipt, exactly one immutable audit, and `UNIQUE(shop_id,reverses_id)` to prevent duplicate postings. Existing eligible receipt is replayed unchanged. Closed financial periods prevent first-time insert; replay of a proven prior posting remains allowed.

## Isolated real PG18 QA (not merchant/UAT)

- `tests/gl05y-full-cogs-reversal-pg.integration.test.ts`: **1/1 PASS** on disposable local PG18, calling actual GL262/263/264/269/274 posting functions; checks original posted/journal audit, full 2-piece 80-poisha COGS reversal, tampered return cost and quantity, missing return, partial document, active G16, serial/batch unsupported, period CLOSED, concurrent exactly-once receipt, cross-tenant and app-role access denied, exact replay.
- `tests/gl05l-cogs-post-pg.integration.test.ts`: **1/1 PASS** after synchronizing isolated reader fixture to GL05Q–X cash/return tables.
- `tests/gl-chart-pg.integration.test.ts`: **1/1 PASS** isolated PG18/Owner API and existing GL contracts, with same shared schema-only fixture; no real customer data copied.
- `tests/gl05q-return-cogs-source.test.ts`: **31/31 PASS**.
- `npm run build:api`: **PASS**. Exact-source Dockerfile.pilot Node/TypeScript/Vite/API build: **PASS**, image `ozzyl-billing:gl05y-full-cogs-reversal-719db31a-20261206` pinned to `719db31a0e0aea75a00308a666d8d94bed834058`.
- `node --import tsx scripts/gl05y-gl274-owner-socket-admission.mjs --dry-run`: **PASS**, production 259 existing receipts, immutable source checksums, backup readiness, app and PostgreSQL healthy; `productionChanged=false` at dry-run.

## Governed migration and release

Admission: `scripts/gl05y-gl274-owner-socket-admission.mjs` — dry-run default; explicit `OZZYL_GL274_ADMIT=YES` to apply, canonical 259→260 locked checksum receipt and readback, no app writer grants. Web release: `scripts/gl05y-full-cogs-image-only-release.mjs` guarded Compose image swap, preserves existing OPS07/G07/G08 default-OFF deployment state and previous image rollback. Run on pcare only and inspect the actual result before claiming Production.

## Explicitly NOT complete

Production currently had **0 original booked COGS journals, 0 physical Return/Partial Return and 0 refunds** in the last verified source census. No true merchant reversal has been posted or externally settled. GL05Y does **not** support tracked/partial returns, GRN-mixed cost, intermediate stock changes, batch/serial, independent cash payout, bank/mobile settlement or source-wide Inventory Asset parity. These require separate source-owned handling, merchant acceptance, and additional restricted financial rules. Do not present GL-05 as fully complete or turn on app-level financial posting based on this migration alone.

## Production deployment verified — 2026-12-06

**Status: LIVE_VERIFIED (restricted function installed; no merchant posting).**

- Forward-only SQL274 owner-socket admission **PASS**; checksum `c06aa81ee07b14cecc0dcdd705a2ec199eafb93a679c0cc2a104ef121ecce46b`; ledger **260/260**. Postflight `GL274_OWNER_ADMISSION_VERIFY_PASS` proves restricted function installed and **ozzyl_app/PUBLIC EXECUTE denied**. All merchant financial row counts and PostgreSQL container unchanged.
- Exact source `719db31a0e0aea75a00308a666d8d94bed834058` image `ozzyl-billing:gl05y-full-cogs-reversal-719db31a-20261206` promoted by guarded `GL05Y_FULL_COGS_IMAGE_RELEASE_PASS`. Running app **healthy**, OCI source revision matched. Previous OPS07 image `ozzyl-billing:ops07-g07g08-pilot-b0d1efce-20261206` retained for image rollback.
- Existing **58** Compose overlays preserved (59 after GL05Y); no unrelated env changes, G07/G08 global routes still **404/OFF**, Storefront parity PASS, anonymous Owner API **401** PASS.
- Repeat release dry-run `GL05Y_FULL_COGS_IMAGE_DRY_RUN_PASS`: `alreadyLive=true`, `productionChanged=false`, backup readiness PASS, ledger 260. App+PG18 health PASS.
- Production source-only postflight census `GL05X_READ_ONLY_SOURCE_INVENTORY_PASS`: 16 invoices; 1 original SALE stock movement; **0** booked SALE COGS journal; **0** GL journal or audit rows; **0** Return/full/partial documents, refunds or cash refund payouts; ordinary app table INSERT and source writer EXECUTE **false**.
- No authenticated real merchant Return/reversal, external bank/cash settlement, mobile native hardware or full inventory reconciliation acceptance has been claimed. **GL-05 remains PARTIAL** outside the narrow restricted SQL274 source writer.

The schema is forward-only: reverting the app image does not erase SQL274. The new function cannot be invoked by ordinary app/PUBLIC roles; this release does not expose a normal posting workflow.
