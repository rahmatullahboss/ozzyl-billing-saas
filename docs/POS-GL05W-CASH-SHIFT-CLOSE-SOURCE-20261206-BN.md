# GL-05W — Refund Cash Drawer Shift Close Snapshot Verification

**Date:** 2026-12-06. **Scope:** Owner-only, read-only Return/Partial Return original COGS source review. **Feature SHA:** `46bbaff143a4ce10b62585ea4124bed1a9650f8e`.

## Reused sources and strict meaning

GL-05V already established the internal `cash_refund_payouts` ↔ `refund_records` ↔ `cash_drawer_events` matching. GL-05W adds source-owned `cash_shifts` close-snapshot reconciliation for all *distinct shifts that contain an internally recorded refund payout for this invoice*. It is not a new drawer writer, an accounting close action, proof of external cash handover, bank/mobile settlement, independent count or immutable COGS reversal.

- For a **CLOSED** shift, prove that its saved `collected_cash_minor`, `cash_refunds_minor`, `cash_paid_out_minor`, `cash_topups_minor`, `expected_cash_minor`, and `variance_minor` equal the source-owned entire-shift drawer event aggregates. Include `CASH_RECORD_CORRECTION` as a subtraction from cash collection. Require `closed_at`, counted cash and snapshot amounts to exist.
- For an **OPEN** shift, classify `OPEN_SHIFTS_PENDING`: no closing snapshot and therefore never claim shift-close reconciliation. This does not by itself falsify physically evidenced original COGS, so it does not trigger an accounting reversal.
- Unknown, missing, malformed or mismatching shift evidence becomes `CASH_SHIFT_CLOSE_SOURCE_CONFLICT` and blocks even an uncertified cost candidate. Count distinct shift IDs, not refund payout events; deny impossible counts or source values.
- Read under the existing Owner session/tenant transaction; no new endpoint or financial privilege; never disclose cashier identity or individual shift IDs in the Owner result.
- Maintain `refundMoneyReconciled=false`, `canPostJournal=false`, `postedReversalJournal=false`; no new SQL274 migration.

## Verified local QA before release

- Focused GL05Q–GL05W tests: **26/26 PASS**, including GL05W closed match, open pending, no payout, missing/invalid/orphan shift proof, numeric and count mismatch, and no posting.
- Exact GL05W source Docker `Dockerfile.pilot` build: **PASS** (Node/TypeScript, Vite, API esbuild), image `ozzyl-billing:gl05w-shift-close-46bbaff1-20261206` pinned to `46bbaff143a4ce10b62585ea4124bed1a9650f8e`.
- Installed PG18 **4/4 read-only PREPARE/EXPLAIN PASS** with restricted `ozzyl_app` role against real schema; fake invoice/shop UUIDs and no merchant data queries or writes.
- Guarded image-only rollout from GL05V reuses source-pinned Compose overlay, current PG checksum ledger and paired backup/recovery evidence. No new migration and no automatic GL posting.

## Deliberate remaining work

Real authenticated merchant refund/source acceptance, actual cash handover/count independence, bank/mobile settlement, durable branch-specific transfer/refund provenance, GL journal reversal idempotency, source digest/Inventory Asset reconciliation remain **OPEN**. Full tracked Return stays blocked unless its independent original cost/custody chain proves complete. The existing GL05V staged-retry incident is separate and not considered resolved solely by this source release.

## Verified Production release — 2026-12-06

- Runtime source SHA `46bbaff143a4ce10b62585ea4124bed1a9650f8e` in image `ozzyl-billing:gl05w-shift-close-46bbaff1-20261206`; OCI revision inspected exact match.
- Guarded `GL05W_SHIFT_CLOSE_IMAGE_DRY_RUN_PASS` and `GL05W_SHIFT_CLOSE_IMAGE_RELEASE_PASS`, independently inspected running app **healthy**; post-release dry-run `alreadyLive=true`, `productionChanged=false`.
- **259/259** installed PostgreSQL ledger checksum receipts, DB container unchanged, 55 prior Compose overlays preserved (56 after GL05W), paired recovery-readiness gate PASS. Storefront parity PASS; anonymous Owner-only return source API **HTTP401**.
- Canonical release source: `scripts/gl05w-shift-close-image-only-release.mjs`, `ops/releases/gl05w-shift-close-46bbaff1.image.yml`; protected VPS source `/data/pos/ozzyl-gl05w-shift-close-46bbaff1-release.yml`. Previous GL05V image `ozzyl-billing:gl05v-cash-evidence-6f8c495f-20261206` retained as rollback.
- No SQL migration, no change of finance privileges or posting authority; no authenticated real merchant cash-shift/return approval performed. Closed shifts are **internally source matched only**, never independent till cash count or bank/mobile settlement verification.
