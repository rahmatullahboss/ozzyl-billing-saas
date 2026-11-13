# Agent 07 — Historical COGS & verified gross margin handoff (2026-11-13)

**Task branch:** `task/agent07-historical-cogs-profit-20261113`  
**Base remote main SHA:** `ffe6eeec4b20331bd78aa0438eb31c5c2455e3e7`  
**Integration authority:** A00 only. **No main merge, production migration or deploy by Agent 07.**

## Source changes (reuse first)

1. Extended existing `src/retail/ri06-verified-margin-service.ts` and `ri06-verified-gross-margin.ts`; no duplicate checkout, refund writer, stock ledger, money table, or migration.
2. Existing `sql/055_cogs_evidence_sidecar.sql` remains byte-for-byte unchanged. Its original receipt/opening provenance, weighted-average valuation and immutable physical SALE/RETURN snapshots are the ONLY admissible historical COGS source. Catalog current cost/price is never a historical fallback.
3. For each original invoice line, compare physical SALE recognized quantity/cost with RETURN quantity/recovered cost; reject cross-line over-recovery even if invoice totals look plausible. Match evidence shop/product/line to original movement and original invoice line; source provenance must include nonblank approved opening or verified receipt reference + source version. Missing sidecar events remain UNKNOWN.
4. Reconcile original line gross, invoice-level discount, immutable tax and partial-return line credits using `allocateVerifiedProductMargin`; invalid rounding/credit, source identity mismatch or unprovable cost invalidates the entire invoice preview. No forced zero-cost fallback; preserve genuinely negative margin.
5. Existing Owner-only 30/60/90-day invoice page and React panel remain authoritative. The page exposes exact BigInt verified-only **current-page** revenue, COGS and gross margin, missing source histogram and product allocations; a current-page subtotal is NEVER the whole-period sum.
6. Added independent opt-in `GET /api/shops/:shopId/retail/cogs/verified-margin-comparison` under the same OWNER membership check, in-transaction OWNER recheck, read-only REPEATABLE READ shop RLS and 3/min rate limit. Existing service does deterministic 25-item keyset batches, single 180-day as-of timestamp, completeness/duplicates/ordering checks and strict 1000-invoice scan ceiling. 30/60/90 current/prior periods only get full-period verified gross margin when EVERY invoice has KNOWN source cost; >1000 returns `TOO_LARGE` with NO monetary comparison.
7. Browser-side `isVerifiedMarginComparisonSnapshot` rejects forged totals, contradictory coverage, invalid cross-window math and tax/return source-basis claims before displaying comparison. These are source-only candidate features; 1000-cap performance on current PG18 schema has NOT been certified.
8. Window basis: invoice issued date (Asia/Dhaka); refund/return evidence is cumulative **as of the current REPEATABLE READ snapshot**, not a historical month-end restatement or cash collected date.
9. Client retains the shared React/Vite/Capacitor UI; native APK update would require a separate versioned build. No Android-native or financial posting changes.

## Explicit fail-closed rules

- Unverified opening, mixed unknown inventory, missing receipt provenance, stale WAC source, old unvalued stock, missing immutable SALE/RETURN COGS, partial delivery, service/untracked item and over-return/over-recovery are **UNKNOWN**, not zero-cost.
- Original bill discount changes revenue, never recognized physical acquisition cost. Coupon discounts must reconcile to the original immutable invoice's effective financial snapshot; current G11 tracked-order coupon posting is deliberately disabled, so unsupported coupon combinations cannot be treated as proven margin.
- Supplier returns/credits and price adjustments are **not** retrospectively rewritten into the immutable original purchase cost. A separate source-backed inventory adjustment and accounting treatment would need A00 approval; this task never treats supplier credit as confirmed cash income or silently lowers historical COGS.
- TAX + partial credit without verified tax allocation remains UNKNOWN. Full/voided/refunded invoices and incomplete return quantity cannot be labeled verified net profit.
- `netProfitMinor` is always null; rent, salary, expense, bank and cash collection are outside verified gross margin.

## QA evidence — distinguish source-matched QA from exact current-main integration

Existing isolated local Agent07 QA checkout `/data/pos/ozzyl-billing-agent07-qa-20261111` was on **old detached SHA `7bfcd14722c0f771f742776875275be6507cbfb7`**, not the current task branch or main.

- `node --import tsx --test` on the seven focused RI05/RI06/G14 files (core, margin, product allocation, service line reconciliation, 180-day period, keyset scale, comparison integrity) — **81/81 PASS**, 0 FAIL / SKIP, at old QA SHA. The source modules and matching tests were selectively ported from that independently tested branch; this is useful source-level evidence only.
- `npx playwright test --config browser-tests/ri06-verified-margin.config.ts` — **7/7 PASS** at old QA SHA, Chromium component harness + mocked API, including 390px, erroneous source response, comparison opt-in, unknown and too-large cases. NOT genuine PG18 HTTP/RLS/security or Android evidence.
- `npm run typecheck` — **PASS at old QA SHA**.
- `npm run build` — **PASS at old QA SHA**, ordinary chunk warnings.
- `node --import tsx scripts/verify-a00-ri05-ri07-qa.mjs` — **PASS at old QA SHA**, disposable PostgreSQL 18: 51 fresh migrations, 51 skipped on replay, 35 core tests and 1 real-DB integration test; disposable database removed.
- **New Agent07 PG18 integration**: `node --import tsx scripts/verify-agent07-margin-pg18.mjs` — **1/1 PASS, 0 SKIP / FAIL** on the existing old detached source QA checkout **with the exact new `tests/agent07-verified-margin-pg.test.ts` and runner overlaid from this task branch**. Disposable native PG18 created, **51 migrations applied + 51 skipped on replay**, DB dropped afterward. Tests real OWNER allow/CASHIER 403, two independent OWNER shops and cross-shop 403/RLS, source-backed `cogs_opening_evidence` + `purchase_receipt_lines`, physical SALE cost, inspected partial RETURN original-cost recovery, supplier-return credit as a separate immutable event, 30/60/90 comparison and `grossMarginMinor` arithmetic. Synthetic data verified: Shop A original COGS 3000 poisha, recovered return COGS 1500, return credit 5000, remaining revenue 5000, net COGS 1500, margin 3500; Shop B accepted purchase 2000/2 units, SALE COGS 1000, original margin 6000 after later supplier adjustment. **Not full latest-main exact-SHA PG18 proof**.

**NOT YET CERTIFIED on the new branch exact SHA:** latest-main TypeScript/build; complete `065` migration roster and fresh PostgreSQL 18 production-copy reconciliation; real Owner-allow/Cashier-403/cross-shop HTTP + FORCE RLS; 30/60/90 source-complete snapshot on restored production-copy data; customer financial and coupon regression against latest main; 1000-invoice performance `EXPLAIN (ANALYZE, BUFFERS)` and timeout budget; real authenticated browser/Android UI; encrypted paired DB+private-media restore; A00 merge/deploy. No fake PASS claims. A00 must fetch the exact branch SHA and reconcile its diff against main before guarded integration.

## A00 follow-up

- Verify original invoice line gross vs authoritative discount/coupon rules on latest main with real synthetic PG18 data; inspect two tenants and refund/supplier adjustments.
- Run the exact task SHA locally: focused `ri05`/`ri06` unit and service tests, full TypeScript/build, tenant/RLS/HTTP, financial reconciliation and browser tests. Include source movement counts missing `cogs_stock_events` and unknown source/version histogram; never derive coverage from catalog cost.
- Review under 055 unchanged checksum and current migrations 056–065+, then consider only A00's independent backup/restore and guarded non-force integration.
- **Full-period comparison** is added as a bounded, opt-in, source-only candidate and only renders full-period money on complete evidence. Source-matched **disposable PG18 two-shop HTTP acceptance passes** (see above), but latest-main exact-SHA PG18, restored data coverage, 056–065+ migration and realistic 1000-invoice performance remain OPEN; the hard ceiling is not production certification. **Audited net profit remains out of scope** without separately proven expense/overhead/finance evidence.
