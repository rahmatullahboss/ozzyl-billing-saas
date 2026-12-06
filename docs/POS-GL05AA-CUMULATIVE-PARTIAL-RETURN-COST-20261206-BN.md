# GL-05AA — Chronological cumulative partial Return cost review

**Date:** 2026-12-06 (Asia/Dhaka). **Status:** LIVE_VERIFIED / READ_ONLY_SOURCE_AND_JOURNAL_READBACK. **Source SHA:** `a9bbc9a02f3c7d514a0566f809fb18321af572ab`. **Base Main:** `dea8d3d11083309582f35eaed2603e7f674b5399`.

## Correctness issue

GL05Q previously checked every physical Return event against `round(originalSaleCost × eventQuantity / originalSaleQuantity)` independently. For a Sale of **three pieces costing 100 paisa**, three successive one-piece Returns produce individually rounded **33 + 33 + 33 = 99**, whereas the historical original booked COGS was **100**. The previous cumulative ceiling check then blocked a legitimately consistent third-event residual. Source return order by random UUID made per-event residual allocation ambiguous.

## Actual implementation

- Existing `src/retail/gl-return-cogs-source.ts` now compares the **chronologically cumulative** original return cost, never current catalog price or blended WAC. For each original SALE stock movement, sorted physical Return events allocate `round(originalCost × cumulativeReturnedPieces/originalSoldPieces) − previouslyVerifiedReturnedCost`. This preserves **33 + 34 + 33 = 100** and never exceeds original booked COGS or original quantity. Ordering is canonical UTC microsecond `stock_movements.created_at` then stock movement UUID. Missing, malformed or reversed timestamps are rejected.
- Existing cross-source safeguards remain: original booked COGS immutable journal and audit, source cost evidence/asset before-after, physical restock, exact SALE link, no duplicate stock movement or evidence, document classification, source-recorded refund money, channel parity, internal payout and custody. Allocation status remains `COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED` at best.
- Owner Return COGS Review contains an **optional collapsed** chronological allocation breakdown with per-event original invoice line, document kind, quantity, cost, accumulated quantity/cost and remaining original quantity/unrestored cost. Values are read-only and bounded by the prior 500-event limit. If ANY source blocker remains, the allocation breakdown is empty and the source cost is `null`, not a fabricated zero.
- `sourceCostMinor` and `originalBookedCogsMinor` continue to reference historical booked cost, not refund payout or independent Inventory Asset ledger balance. `canPostJournal=false`, `refundMoneyReconciled=false`, `inventoryAssetBalanceReconciled=false`; GL05Z stored-journal status remains independent.
- **No schema migration**, no Finance writer, no new API endpoint, no approval blocker, no Production merchant data mutation. Legacy ordinary immediate Refund writer currently only supports full refunds. Real Partial Return is a **tracked-order** workflow; this allocation is necessary evidence but does **not** enable tracked original COGS or partial adjustment posting. Every such path remains fail-closed.

## Local acceptance (real source / isolated PG18)

| Verification | Result |
|---|---|
| GL05Q–X, GL05Z, GL05AA focused source/unit tests | **40/40 PASS** |
| Exact three-piece residual 33+34+33, shuffled chronological order, cash/source reconciliation | **PASS** |
| Wrong per-event cost, reversed/invalid calendar or timezone timestamp, duplicate/over-quantity source, no-journal assertion | **PASS** |
| Isolated GL05L PG18 owner/app source review and returned source allocation | **1/1 PASS** |
| Isolated GL05Y PG18 full reversal/permission/replay regression | **1/1 PASS** |
| Isolated GL chart migration/API/source regression | **1/1 PASS** |
| `npm run build` TypeScript/Vite/API | **PASS** |
| Source-pinned Dockerfile.pilot exact app build | **PASS**, image `ozzyl-billing:gl05aa-cumulative-cost-a9bbc9a-20261206` |

## Production release — independently verified on 2026-12-06

- OPS01-owned canonical SQL275 was admitted first, receipts **261/261**. GL05Z forward-only SQL276 Owner-only `g17_cogs_reversal_journal_readback` admission then passed `GL276_ADMISSION_DRY_RUN_PASS`, `GL276_ADMISSION_PASS`, `GL276_ADMISSION_VERIFY_PASS`. Exact SQL276 checksum `07b4f981e06263c1169156ffd78f2fef8e1e2da85c451ac4dc05ac523a1e2b2d`, ledger **262/262**. Ordinary app/public journal INSERT/EXECUTE still denied. Merchant money row counts and PostgreSQL container unchanged.
- The combined GL05Z + GL05AA source image `ozzyl-billing:gl05aa-cumulative-cost-a9bbc9a-20261206`, OCI revision `a9bbc9a02f3c7d514a0566f809fb18321af572ab`, is **Production LIVE and healthy**. Guarded image-only release returned `GL05AA_CUMULATIVE_COST_IMAGE_RELEASE_PASS` (source pinned, `postgresUnchanged=true`, `otherComposeFieldsUnchanged=true`, `storefrontParity=true`, anonymous Owner 401 and G07/G08 global 404/OFF). The previous GL05Y image `ozzyl-billing:gl05y-full-cogs-reversal-719db31a-20261206` is retained for image rollback.
- **59 previous Compose overlays preserved**, now 60 including GL05AA. Repeat `node --import tsx scripts/gl05aa-cumulative-cost-image-only-release.mjs --dry-run`: `alreadyLive=true`, `productionChanged=false`, backup readiness and app/Postgres healthy PASS.
- Post-release read-only source census: 16 invoices, 1 sale stock movement, **0 original booked COGS journals**, **0 GL journals/audit rows**, **0 physical Return/full/partial documents**, **0 recorded Refund/cash payout**. Ordinary app COGS post EXECUTE and journal INSERT both false, no synthetic financial source posted.
- Production release is **read-only source/accounting review**, not a complete GL-05 finance cutover. No actual merchant partial/tracked COGS posting, bank/mobile settlement, independent drawer count or full Inventory Asset reconciled result is certified. OPS01 Owner Setting activation continues under its own restricted writer and remains globally G07/G08 OFF.

## Operational commands and source

Production owner-socket SQL276: `node --import tsx scripts/gl05z-gl276-owner-socket-admission.mjs --verify` (now also supports this exact GL05AA image) to read back immutable source/grant evidence. App release: `scripts/gl05aa-cumulative-cost-image-only-release.mjs`, pinned overlay `ops/releases/gl05aa-cumulative-cost-a9bbc9a.image.yml`. The image-only deploy does not reverse schema: SQL275 and SQL276 remain forward-only. No separate GL05Z image promotion is needed because combined source contains GL05Z journal readback.

**GL-05 remains PARTIAL:** full genuine merchant source E2E, tracked original COGS and partial Return journal writer, external settlement and overall Inventory Asset/GL reconciliation remain open.
