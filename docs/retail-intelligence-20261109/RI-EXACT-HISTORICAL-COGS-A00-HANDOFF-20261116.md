# RI — Exact Historical Cost Evidence, Physical Reversal and Performance Review
**Date:** 2026-11-16
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Task branch:** `agent/ri-historical-cogs-analytics-20261115` (reused, no new stock writer)
**Prior task SHA:** `725fec552ad80c67a0e02c39ff2185f85c5cc0b7`
**Canonical audited base:** `origin/main@31d8e757a5f545039977db9cd517b646f4298dfc`

**IMPORTANT A00 integration truth:** PR #50 (`integration/a00-pos-wave2-reviewed-20261116`, head `5c23fbef60de9bbc04b9e2df121deef69f8cb3e0`) is **DRAFT, OPEN, NOT merged to main**. It includes the earlier RI branch at SHA `725fec55` in source but does not include this newer cost proof. A00 owns the next integration; do not merge/deploy independently.

## Reused — no rebuilding

Preserved original `sql/055_cogs_evidence_sidecar.sql` byte-for-byte; current native 72-migration ledger and SHA256 history unchanged. Reused immutable purchase receipt lines and order-line pack quantities, accepted stock `PURCHASE`, approved opening, `SALE` moving WAC, inspected physical `RETURN`, supplier return/credit records and established RI06 gross margin / CSV source read models. Cash, bank, supplier receivables, provider settlement, coupons, G12 checkout and other financial writers remain untouched. No zero-substitution for unknown source cost.

## Delivered source-audit read model (this task)

- New `src/retail/cogs-physical-evidence-audit.ts`: bounded `stock_movements` + `cogs_stock_events` source audit under transaction-local shop RLS, join verified original `purchase_receipt_lines`, `purchase_order_lines` (MUS pack conversion), `purchase_supplier_returns` and exact immutable approval/opening versions.
- `VERIFIED_RECEIPT` references require a matching **real source PURCHASE event** (same shop, product, original receipt line, physical quantity/before/after and immutable valuation version). Opening version must match its original approval timestamp. A forged, missing, stale or too-large source array cannot claim known COGS.
- For **PURCHASE**, the original receipt line, actual received base units, original whole-receipt cost, pack quantity and base units per pack are audited. Purchase acquisition cost is NOT sale COGS or supplier-return cost. Pack quantity uses integer thousandths for exact conversion (e.g. 1 box × 2 base units; 0.5 pack × 12 units = 6). A quantity mismatch fails closed.
- For a known **SALE**, the historical WAC amount and source references are inspected. **Not exact sold-lot allocation**: a proven WAC pool can include multiple original receipts and approved opening sources. No invented per-lot allocation. The response always declares `exactSaleLotAttributed:false`.
- For an inspected **RETURN**, a known source-backed original sale's recovered cost can be verified; it is independent of refund cash/payment settlement.
- For **SUPPLIER_RETURN**, the exact original receipt line and whole-receipt acquisition cost can be verified, but stock-asset cost delta remains **`UNKNOWN_PHYSICAL_COST` / `verifiedPhysicalCostMinor:null`**, even if a supplier credit note/AP offset/refund exists.
- For ordinary **REFUND**, SQL 055 records unknown physical cost (no original SALE COGS reversal for this kind). The reported physical COGS and aggregate margin remain `UNKNOWN`; no cost writer created. A00 must approve a forward-only, independently reviewed refund reversal writer.
- `GET /api/shops/:shopId/retail/cogs/physical-evidence?productId=<uuid>&limit=50`: OWNER-only, active subscription, in-transaction OWNER recheck, strict Zod, shop scoped `REPEATABLE READ READ ONLY`, rate-limit, bounded 1..100 movement entries. Uses `limit+1` to expose `moreHistoricalMovementsAvailable`; `recordedEventPageExhausted` does **NOT** certify that historical missing movements did not happen.
- Existing Owner `COGSCoveragePanel` now offers opt-in **মূল Receipt/COGS প্রমাণ**. Displays original receipt identity, original pack conversion, source-backed cost, supplier return UNKNOWN, and bounded/older-history warning. UI fails closed on forged UNKNOWN with a numeric cost. 320/390px Chromium tested.

## Real full REFUND vs tracked RETURN — independent distinction

- Canonical `src/retail/refund-repository.ts` currently emits **stock kind REFUND** for an ordinary full refund, with `reverses_id` referring to original SALE. SQL 055 has SALE, inspected RETURN and VOID specific compensation, but **does not recognize REFUND** for its original COGS reversal. The real PG18 test proved physical inventory restored while the REFUND sidecar returned unknown physical cost, and financial margin was not claimed. This is **not complete** and needs an A00-approved, reviewed forward writer.
- Tracked inspected `RETURN` currently has source-backed proportional cost recovery from immutable original sale (real 2-unit SALE cost 3,000 minor; 1-unit inspected return recovered 1,500 minor). Never confuse this with a generic ordinary REFUND.
- A real loss sale had gross revenue 1,000 minor vs original COGS 2,000 minor; displayed margin **-1,000 minor** before refund, not clipped. After full refund with missing original return-credit reconciliation, RI06 showed **INVALID_FINANCIAL_EVIDENCE** with `grossMarginMinor:null` (not net profit).

## Supplier return and exact receipt/lot

- Real original purchase: **1 pack × 2 base units**, accepted receipt cost 2,000 minor. 1 base unit sold at recognized physical WAC 1,000 minor. Remaining 1 base unit physically supplier-returned; `purchase_supplier_returns` preserves receipt identity and supplier credit 1,000 minor; SQL 055 has cost impact `NULL` / `MISSING_COST_EVIDENCE` and MUST NOT substitute supplier credit or whole receipt amount as stock cost reversal.
- Current `purchase_receipt_lines` identifies **original acquisition receipt line**. It is **not an immutable sale-to-lot allocation**. A00 / MUS / pharmacy lot owner must approve a canonical component/lot allocation writer before claiming exact sold lot cost; a mixed-box `retail_scan_groups` is selection-only and never an additional stock/COGS ledger. No fabricated bundle cost.

## 1,000+ invoice review (native disposable PG18)

- Real 1,200 extra invoices plus 2 original source invoices were inserted into isolated shop A. RI06 180-day comparison and daily/monthly aggregate correctly returned `TOO_LARGE` with no partial gross margin/CSV.
- Isolated `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` for tenant-scope and 180-day filtered invoice count used **`invoices_shop_date` Index Only Scan**. One observed execution: ~**1.07 ms** (varies by run), 1,202 rows, 27 shared-hit blocks, 1,202 heap fetches due to new unvacuumed test data. The earlier run was ~1.06 ms. This is ONE disposable fixture snapshot, **not production p95**, not 1,200-row *full margin join* throughput, and not approval to remove the 1,000 guard.
- Scalable >1,000 source-backed aggregate/exports remain an A00 architecture + production-copy `EXPLAIN`/buffers/p95 / restricted role + historical data quality release gate.

## QA outcomes — tested on this RI branch, NOT on PR #50 combined SHA

- `node --import tsx scripts/verify-agent07-margin-pg18.mjs`: **PASS**, real isolated PG18, **72 fresh migrations + 72 checksum-safe replay**, real HTTP source audit, Owner/Cashier/cross-shop 401/403, full REFUND unknown, supplier return unknown, inspected return proportional recovery, real pack purchase, -1,000 historical loss, 1,200+ scan guard; disposable DB dropped.
- 18 focused test files including `ri-exact-source-proof.test.ts`: **135 total, 134 PASS, 1 SKIP, 0 FAIL**. 9 focused new source proof/pack tests PASS.
- Real Chromium: `ri-exact-cost.config.ts` **2/2 PASS**, `ri06-verified-margin.config.ts` **9/9 PASS**, `ri02-product-intelligence.config.ts` **1/1 PASS**.
- `npm run build` (tsc, React/Vite, Fastify/esbuild) **PASS**, existing dependency annotation and chunk-size warnings only. No live Android device, native signing, provider settlement, production write or activation.

## Independent local A00 PR #50 integration rehearsal (NO PR mutation)

- Verified previous RI SHA `725fec55...` is an ancestor of PR #50 head `5c23fbef60de9bbc04b9e2df121deef69f8cb3e0`. PR #50 remains **DRAFT/OPEN, not merged to main**.
- Created an isolated detached review worktree at this A00 head and applied the RI exact-source-proof code with `git cherry-pick --no-commit`. **0 file conflicts**, `git diff --cached --check` PASS. This is a local dry run; PR #50, its remote branch and `main` were NOT changed.
- On that combined local source: `npm ci --ignore-scripts` PASS, `npm run typecheck` PASS, 9/9 focused exact-source proof tests PASS, fresh native PG18 with 72 migrations/replay and real two-shop/REFUND/source evidence PASS, and `npm run build` PASS. The combined disposable DB was dropped. One-shot 1,202-row count index scan was ~1.07 ms (not p95).
- These checks do not certify the other A00 G11/G12/G13 release gates or authorize the finance writer/migration. A00 must pull the finalized RI SHA, review and integrate it into the latest PR #50 head, recheck combined regressions and approve separately.

## A00 mandatory finance/writer decisions

1. **Forward-only REFUND original-cost compensation:** reserve a noncolliding new SQL number, never modify SQL 055 or historical SHA. Use canonical stock transaction and original SALE `reverses_id`, exact same shop/product/line, immutable recognized source/cost, replay fencing, row locks, cumulative over-return bounds, and fail-closed unknown provenance. Independently check interleaved purchases/returns; never rewrite original sale-time COGS. A00 must review restricted writer permissions, effective FORCE RLS and provider money separation.
2. **Supplier-return stock WAC/lot:** document selected exact physical receipt lots vs pooled stock and proof of return allocation. Supplier credit/AP offset or refund receivable is a financial event, not COGS; unknown lot allocation cannot emit a known stock asset delta. Require immutable movement evidence and bounded cumulative quantity/cost, concurrency/replay and account reconciliation.
3. **MUS multi-unit/mixed bundle:** require original unit/base conversion and immutable **per-component canonical SALE stock events** attributable to invoice, not standalone `retail_scan_groups` suggestions. No fictitious virtual stock or extra COGS writer. Test two-shop isolation and fragmented deliveries, restock/damage/returns.
4. **Financial classification:** full refund ledger recognized separately from G13 provider/bank settlement. No audited net profit, expenses or synthetic historical acquisition costs.
5. **Scale and migration:** large-volume 1,000+ full-margin source aggregation and report/external CSV proof require production-like PG18 data, p95, recent missing historical movement histogram, query/index plan, independent review and authorized rollout.

**Handoff:** This is a tested, safe **read-model, original purchase/receipt/pack proof and source-gap audit**. Exact full refund/supplier-return asset compensation, sale-specific lot attribution, verified mixed-bundle historical COGS, true >1,000 aggregation and production device acceptance remain blocked pending A00 authorization. Do not independently merge/deploy.
