# GL-05Q — Return/Partial Return Original COGS Cost Source Review

**Date:** 2026-12-05. **Repo:** `rahmatullahboss/ozzyl-billing-saas`. **Branch:** `task/gl05q-return-cogs-source-readonly-20261205`.

## Exact feature scope (NO SQL274 needed)

The existing database already has return and original-sale source evidence, the GL05M immutable COGS journal/audit reader and original source-validation predicates. GL05Q **reuses** these instead of introducing a redundant schema migration or additional activation/approval controls. The database ledger therefore remains 259 migrations. This is **READ-ONLY ORIGINAL RETURN COST SOURCE ELIGIBILITY**, *not* a completed COGS reversal, not a posting command, not a refund-money adjustment and not a certified Inventory Asset statement.

- Owner-only `GET /api/shops/:shopId/accounting/return-cogs-source/:invoiceId`: existing Owner session, shop identity and active subscription; one read-only scoped REPEATABLE READ transaction. Source-only inputs: invoice UUID and shop-scoped session; no client-supplied cost, source mapping, quantity or journal digest. Browser results are private/no-store.
- Original `SALE` rows: require same invoice line and product, signed negative movement, before+delta=after, actual `cogs_stock_events` signed-scope evidence, zero unknown cost, positive exact source cost and matching Inventory Asset difference. Reuse the existing SQL `originalCogsSourceProofSql` to check the original **APPROVED_OPENING** or exact purchase receipt/PO→GRN acquisition-cost provenance. Synthetic, current catalog cost or unlabeled WAC estimate cannot substitute.
- Return `REFUND` or physically-restocked `RETURN`: require an explicit original SALE movement relationship (`reverses_id` or previously installed pharmacy original-sale ID), exact shop/product/line, a real refund/inspected restockable partial-return document, source-evidence match to that original SALE and verified purchase/opening reference. Positive physical delta, zero unknown portions, signed Asset restoration and the same half-up prorated original SALE cost must agree.
- Cumulative return quantity and cost for all moves linked to one original SALE must remain bounded by that original sale's quantity/cost, and the aggregate source allocation must be consistent. Missing/duplicated documents, absent or overflowed source rows (500 each), mismatched audits, missing linked sale, partial data, cost mutation, missing physical restoration or an unposted original `SALE_COGS_VERIFIED` journal **BLOCK** the result. A source with no physical return cannot be silently represented as a zero reversal.
- The original booked COGS reader `g17_cogs_journal_reconciliation` is reused; requires previously posted original debit/credit cost match and immutable original audit count. No write SQL, no new runtime table privileges and no GL posting EXECUTE grants.
- Even all source checks passing returns **`COST_REVERSAL_SOURCE_CANDIDATE_UNCERTIFIED`** with `postedReversalJournal=false`, `refundMoneyReconciled=false`, `journalReceiptDigestReplayed=false`, `inventoryAssetBalanceReconciled=false`, `canPostJournal=false`. This is not a posting admission: location/serial conditions and source-specific double-entry reversal still require further formal coverage.

## UI and QA

- Reuse Owner Accounting Settings, adding compact *Return / Partial Return — Original COGS Source* with invoice UUID, original SALE count, physical return count and record count, source candidate cost, booked original COGS and explicit blockers. No new save/approval/post button.
- Combined original COGS, account/GL, source digest, opening guide, manifest and GL05Q tests: **30/30 PASS**, including **genuine isolated PostgreSQL18** actual GL269 booked sale then actual physical refund restoration with exact original source and 40 minor-unit candidate; after tampering with asset cost, BLOCK; missing original and foreign-shop accesses DENIED; normal app SELECT permitted only on existing source tables according to existing role grants. GL05Q isolated pure tests **4/4 PASS**: partial cumulative returns, tamper, missing docs/source/audit, scan and missing stock proof.
- Mobile Chromium Fiscal suite **8/8 PASS**, 390px, shop change clears previous invoice evidence and no financial write requests.
- TypeScript, Vite, Capacitor sync and debug Android preflight **PASS**; Android v42 `1.2.39-return-cogs-source-qa.20261205` offline debug built, SHA256 `166bff50545a31970c3a60e4aa324642aa494ae05983470cd1caedf247604785`. No physical-device install, production Android signing or scanner/printer acceptance.

## Verified Production release — December 5, 2026

- **Source:** exact Main feature commit `f21f20dfa20b06f7501cd3e80765b197e818bc3b`; Docker image `ozzyl-billing:gl05q-return-f21f20df-20261205` built with matching `org.opencontainers.image.revision` and deployed image-only. Running app inspected **Healthy**.
- **No migration or hidden policy switch:** SQL ledger remains **259/259**, last SQL273. SQL274 unclaimed. Existing source validation, POS Return tables and immutable Journal reader reused; no new schema, financial posting permissions, approval gates, database role, owner credential or changed secrets.
- **Production guards:** `GL05Q_RETURN_IMAGE_DRY_RUN_PASS` then `GL05Q_RETURN_IMAGE_RELEASE_PASS`; idempotent `GL05Q_RETURN_IMAGE_ALREADY_LIVE_PASS`. Guard accepted fresh paired encrypted backup/recovery material, **48 Compose overlays** preserved, database container unchanged, Storefront public-read parity and anonymous Owner return-source route HTTP401 PASS.
- **Financial nonmutation:** Live ledger: **259 migration receipts, 0 GL journal rows, 0 source audit rows**. The ordinary `ozzyl_app` role still has no GL262 original-Invoice or GL269 COGS financial posting EXECUTE. Source candidates are **not** posted immutable reversals and the Owner UI cannot initiate any journal mutation.
- **Canonical guarded deploy:** `scripts/gl05q-return-image-only-release.mjs`, `ops/releases/gl05q-return-f21f20df.image.yml` and protected VPS overlay `/data/pos/ozzyl-gl05q-return-f21f20df-release.yml`. Previous GL05P image retained for rollback. Source tests and Android artifact checksum are in the acceptance section above.
- Actual merchant return sources/journals were not available in this release (journal count zero); the confirmed 40-minor-unit source example is **isolated synthetic PostgreSQL18**, not a real merchant posting or live financial acceptance.

## Source-duplicate hardening follow-up — 2026-12-05

- A repeated original Return stock-movement ID or repeated Return COGS evidence ID must produce `RETURN_SOURCE_EVIDENCE_DUPLICATED` and `BLOCKED` instead of counting that same physical cost twice. Unique genuine returns remain eligible for the existing uncertified read-only candidate result.
- Exact-branch local isolated unit run (Node 22 + tsx): **5/5 PASS**. Red baseline using GL05Q deployed source + new regression test: **4/5 PASS, 1 expected FAIL** (duplicate source incorrectly produced candidate). Only `gl-return-cogs-source.ts` and its focused unit test changed; no SQL, no financial posting, no new privileges, and no frontend change.
- This follow-up is **source-only until a separate verified image rollout**. The previously documented Production GL05Q image remains a historical live release record, not evidence that this hardening has deployed.

## Remaining

Implement actual source-specific **immutable and idempotent reversal journal** once all forms are covered: fully/partially received, damaged or nonstock salvage, tracked returns, prescription batch, cross-branch locations and serial custody, prior stock disposal/transfer, refunds and accounting period policy; preserve accounting journal balance and exact replay/rollback semantics. Full Inventory Asset reconciliation and merchant source acceptance are still missing. Ordinary POS app execution of financial posting remains disabled.
