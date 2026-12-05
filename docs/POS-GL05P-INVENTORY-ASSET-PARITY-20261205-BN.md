# GL-05P — Shop-wide Inventory Asset Numeric Parity (Read-only)

**Date:** 2026-12-05. **Repository:** `rahmatullahboss/ozzyl-billing-saas`. **Task:** `task/gl05p-inventory-asset-parity-readonly-20261205`.

## Exact scope

This is an Owner-only read model comparing the **previous completed Asia/Dhaka day** of source-proven, shop-wide physical Inventory Asset with the **booked** GL Inventory Asset account position at the same completed-day boundary. It is **not** audited full reconciliation of Inventory Asset, Balance Sheet or P&L. A matching number MUST NOT enable journal posting.

- Reuses the existing `loadHistoricalOpeningInventory` GL04E source chain, bounded at **5,000 tracked products**, per-product immutable opening/purchase receipt/stock movement evidence, stable read-only **REPEATABLE READ** transaction, and the strict budget/timeout logic; no guessed current catalog cost. If unknown/stale product, budget/scan failure, today/future source, return/source gap or missing source: no verified source asset total. It does NOT backfill the missing amounts or assume unknown costs are zero.
- SQL273 `g17_inventory_asset_posted_position(shop,completed_day)` exposes only a bounded aggregate of the latest Owner-mapped `INVENTORY_ASSET` account from immutable `gl_journal_entries`, with actual signed audit counts, debit/credit, mapped active account revision and source-kind account drift indicators. Scans at most **10,000 journal headers**, returns an explicit scan-overflow flag (no partial totals), and permits previous completed days only. It grants *only* Owner-proven **read-only** function EXECUTE to `ozzyl_app`; direct Journal SELECT/INSERT and restricted invoice/COGS writers remain forbidden. No PUBLIC grant.
- Existing Owner `GET /api/shops/:shopId/accounting/inventory-asset-parity` uses the read-only scoped signed transaction with no customer-controlled as-of day or amount. It reports `SOURCE_SCAN_INCOMPLETE`, `ACCOUNT_MAPPING_MISSING`, `ACCOUNT_MAPPING_STALE`, `BOOKED_JOURNAL_SCAN_OVERFLOW`, `NO_BOOKED_INVENTORY_ASSET`, `POSTED_JOURNAL_AUDIT_MISSING`, `COGS_POSTED_IN_OTHER_INVENTORY_ACCOUNTS`, `NUMERIC_DIFFERENCE`, and **`NUMERIC_PARITY_ONLY_UNCERTIFIED`**, never `RECONCILED`. A numerical difference is only displayed after source proof, valid mapped account, existing audited journals, bounded scan and no misattributed COGS account.
- Owner Fiscal Settings has a compact mobile-responsive read-only Inventory Asset comparison section showing previous completed day, tracked and unknown products, stock asset total, booked asset total, difference, mapped journal count and immutable audit count. No extra approval, certification, activation or posting control.

## Acceptance

- GL252–273 isolated PostgreSQL18 exact migration chain: **1/1 PASS** in the restricted COGS posting suite, booked original COGS inventory credit `80` minor units yields GL Inventory Asset **-80**, after second actual synthetic posting asset credit `120`, immutably audited 2/2. Normal `ozzyl_app` may read only the aggregate, and is denied raw `gl_journal_entries` access and foreign shop. No generic posting permission.
- Native Owner API PostgreSQL18: anonymous HTTP401, cashier/cross-shop HTTP403, empty store reports missing mapping, and no posting/write.
- Combined PostgreSQL18, migration manifest, GL04K and pure projection tests **26/26 PASS**. Includes incomplete/tainted source, no actual journal, unmapped/stale account, wrong audit count, other COGS Asset account, changed balance, scan overflow and exact numeric equality remaining explicitly uncertified.
- 390px Mobile Chromium **7/7 PASS**; shop isolation and no POST.
- TypeScript, Vite build, Capacitor sync, portable Android preflight **PASS**; Android debug v41 `1.2.38-inventory-asset-parity-qa.20261205` built offline with SHA-256 `98296e6cba28c92727521625b397168f91204d9c2815b32a966da632fa0f17a8`. No physical device install, native peripherals acceptance or production-signed Android package claimed.

## Verified Production release — December 5, 2026

- **Feature source:** exact `096058a6f71f7c3d21286a109d8131a9878d289a`, non-force merged into Main. Docker image `ozzyl-billing:gl05p-inventory-096058a6-20261205` built from source and deployed by the image-only script, app **Healthy**. GL-04K first-use opening guide and all GL05L–GL05O read-only source checks remain included.
- **SQL273:** source SHA256 `61f161a79a57d7fe9c53084bcb9551c6c3a629546463e5821a7bea39a4d80681`. Guarded Owner-socket `--dry-run`, `--apply` and subsequent `--verify` **PASS**. Immutable migration ledger moved from **258→259/259**, historical checksums unchanged, paired encrypted recovery media validated. PostgreSQL container unchanged.
- **Privileges:** `ozzyl_app` may execute only the Owner-proven **read-only** `g17_inventory_asset_posted_position(uuid,date)` projection; PUBLIC EXECUTE denied. Direct `gl_journal_entries` and `gl_journal_source_audit` table access and normal app GL262/GL269 posting execution remain **DENIED**. Production currently contains **0** GL journal entries and **0** source audit rows; no merchant financial posting was performed.
- **Image release:** `GL05P_INVENTORY_IMAGE_RELEASE_PASS` and idempotent `GL05P_INVENTORY_IMAGE_ALREADY_LIVE_PASS`. Exactly 47 previous Compose overrides preserved, database container and all other Compose fields unchanged, storefront public smoke parity and anonymous Owner endpoint HTTP401 PASS. Prior GL05O image retained for rollback.
- **Release provenance:** `scripts/gl05p-gl273-owner-socket-admission.mjs`, `scripts/gl05p-inventory-image-only-release.mjs`, `ops/releases/gl05p-inventory-096058a6.image.yml`, VPS-only overlay `/data/pos/ozzyl-gl05p-inventory-096058a6-release.yml`.
- No actual merchant Journal source rows existed to prove numeric equality in Production. Missing journals do **not** display a fabricated zero balance, and numeric matching would still be `NUMERIC_PARITY_ONLY_UNCERTIFIED`, not audited reconciliation.
- Android debug v41 built locally; not physically installed or signed for distribution. No scanner/printer acceptance was claimed.

## Remaining

Full Inventory Asset reconciliation needs verified operational opening GL imports, journal source completeness and immutable receipt digest, all historical mapping changes, adjustments, tracked/partial return and exchange accounting, corrected source values, and actual merchant end-to-end acceptance. **Never assert** `inventoryAssetBalanceReconciled:true`, `financialStatementsCertified:true` or automated posting from this read-only parity test.
