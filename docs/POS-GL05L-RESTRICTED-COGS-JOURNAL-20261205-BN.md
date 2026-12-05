# GL-05L — Restricted source-locked COGS Journal Engine

Date: **2026-12-05**. Repository `rahmatullahboss/ozzyl-billing-saas`.
Owner project: POS G17 Accounting; feature branch `task/gl05l-restricted-cogs-post-20261205`.
This release is an intentionally **restricted DB engine**, not automatic merchant accounting.

## Exact implemented boundary

`sql/269_gl_verified_original_cogs_post_engine_restricted.sql` adds `g17_post_verified_cogs_engine(shop_id,invoice_id)` and does not change or write historical invoices/stock on migration. No new accounting gate, reviewer, certification, or mandatory activation setting was added.

The PostgreSQL SECURITY DEFINER function only runs under a verified, still-active signed Owner session, with **no ordinary `ozzyl_app` EXECUTE grant** and no HTTP/Android posting endpoint. For an eligible POSTED, non-tracked, no-return/correction immediate sale of **plain integer PCS** physical items (no MUS conversion, bundle or delayed delivery), it requires:

- Existing immutable and audited `INVOICE_ISSUED` journal. Runs the canonical **GL262 exact replay** verification instead of inventing another invoice/tax/payment digest, so an edited invoice source blocks COGS
- Every original invoice line must be physical/tracked, completely delivered and exactly represented by its original SALE stock movement quantities, with limited 100-line / 500-event scans
- Every movement must have same-shop/same-product/same-line original cost evidence, exactly matching stock before/after, physical quantity and cost-to-asset delta; no unknown cost quantity
- Every original approved Opening or authentic Purchase Order → GRN → PURCHASE Stock Movement → Valuation evidence reference is independently checked at posting time against original reference and source version; any lost/altered original cost source blocks the entire invoice
- Original Invoice Dhaka issue-day and all qualifying stock movements must share the issue day; future/earlier source moments are not silently shifted to another financial period
- Two configured, active, version-exact, distinct chart accounts: **COGS_EXPENSE** (DEBIT) and **INVENTORY_ASSET** (CREDIT), exact integer minor units and bounded sum
- The original journal receipt, canonical sorted movement/source evidence, monetary total and unique invoice identity form a database-owned SHA-256 source digest; `gl_journal_source_audit` records actor and source; DB GL257/GL260 forces RLS, immutable receipts, period OPEN, no duplicate

On success, the function creates **one balanced and audited** source-linked `SALE_COGS_VERIFIED` journal. Identical retry returns its original journal ID without another insert, including after the month is CLOSED. Changed source, missing original invoice journal, unsupported returns/negative corrections, missing proof, wrong account category, cross-tenant or closed-month first posting fail.

## Evidence

- Isolated **PostgreSQL 18 exact migration GL252–269** replay with synthetic source, existing GL257 journal and GL260 period trigger: journal creation + exact replay, 80 minor-units balanced, immutable source audit, original Opening cost; second invoice original verified PO/GRN source; tampered Purchase cost rejected; closed-period new write denied; identical readback accepted; altered original cost/foreign Owner session rejected, app-role EXECUTE denied
- Existing GL chart + migrator regressions **7/7 PASS** alongside the new native PG test
- GL05K Owner read-only source checker still does not execute this function. Existing POS receipt/payment/return writers unchanged
- No real merchant Invoice/Stock/Journal was posted during acceptance; **no production merchant posting** is required for feature installation. Not a claim of full Inventory Asset reconciliation, complete gross margin, return COGS, settled cash/bank balance or audited P&L


## Verified Production release — 2026-12-05
- Feature source merged non-force Main at `5f57467fb38c46ded32403473c7d5ded4df91bd3`; GL04I GL268 authentic migration preserved; Docker image `ozzyl-billing:gl05l-cogs-5f57467f-20261205` built from exact SHA and inspected **healthy**.
- SQL269 original source SHA256 `be087dcd1446aa643404f5c676f57b092471a206346925509983b75e3be99663`. Production before migration **254** receipts, after **255/255** receipts with historical checksum parity. No real merchant journals created; `gl_journal_entries` and `gl_journal_source_audit` remained **0 rows**, invoice/stock counts unchanged. PostgreSQL container unchanged.
- Initial SQL269 admission script returned an error **after COMMIT** in a postflight privilege query incorrectly checking a textual `PUBLIC` role. Production readback confirmed SQL269 already committed, so there was **no repeat migration**. Corrected check uses `pg_proc` ACL enumeration and a safe `--verify` mode. `GL269_POSTFLIGHT_READBACK_PASS` confirmed 255 receipts, no PUBLIC/ozzyl_app execute and no new merchant posting before and after app release.
- Image-only rollout `GL05L_COGS_IMAGE_RELEASE_PASS`, then `GL05L_COGS_IMAGE_ALREADY_LIVE_PASS`. 41 previous Compose overlays, environment and database image unchanged; public Storefront parity PASS; anonymous Owner-only COGS endpoint HTTP 401; paired encrypted recovery proof accepted. Prior `gl05k` image available for rollback. Canonical release overlay `ops/releases/gl05l-cogs-5f57467f.image.yml`; stable host overlay `/data/pos/ozzyl-gl05l-cogs-5f57467f-release.yml`.
- Targeted source-linked SQL269 tests **1/1 isolated PG18 PASS**, combined GL chart/manifest **7/7 PASS**, TypeScript & Docker build PASS. No Android UI/native changes relative to debug v37; no new debug APK or real device evidence claimed.

## Pending before ordinary app posting

Add source-locked operational transaction entry and correction/return/exchange/partial delivery coverage; verify inventory ledger opening and running asset reconciliation, stock valuation source completeness and product-specific COGS exactness in live merchant data. Do not grant generic posting permission prematurely.
