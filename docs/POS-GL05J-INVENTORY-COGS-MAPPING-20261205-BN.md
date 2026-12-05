# GL-05J — Configurable Inventory Asset & COGS Expense Account Mapping

Date: 2026-12-05. Base Main prior to GL04G reconciliation: `7bb45eebc972d72e6638f346a52270fc4844dc70`. Task branch `task/gl05j-cogs-account-mapping-20261205`.

GL266 extends the **existing same-shop, append-only GL256/258 mapping revision history** with two optional semantic slots:
- `INVENTORY_ASSET`: active shop-owned Asset account, revision-bound.
- `COGS_EXPENSE`: active shop-owned Expense account, revision-bound.

Existing Receivable, Cash/Bank/Mobile recorded clearing, Sales Revenue and Sales Tax continue in the **same mapping revision**. No automatic accounts, inferred costs, activation/certification gate, financial posting, migration write to merchant data or third-party settlement verification.

The SQL creates `g17_all_account_mapping_put`, validates exact current chart revision/kind/tenant and unique IDs with owner-signed transaction, and rewrites the prior **six-slot** `g17_account_mapping_put` as a compatibility wrapper preserving Inventory/COGS. The older **four-slot** `g17_payment_mapping_put` already delegates to the six-slot writer; both old apps and rollback therefore preserve the newly configured eight-slot values. Revisions are immutable; exact retry returns canonical receipt.

New full GET/PUT `/api/shops/:shopId/accounting/all-account-mapping` is Owner-only, with the same no-store and row authorization contract. Existing four-/six-slot endpoints remain unchanged and expose only the slots they understand. Shared Web/Capacitor Owner Chart UI shows eight filtered Account slots with exact save/retry proof, same-shop isolation and 390px support.

**QA evidence (isolated pcare PostgreSQL18 and Chromium):**
- PG18 exact GL252–266 migration/manifest 6/6 PASS after merging canonical GL04G migration265, covers all eight categories, wrong type/tenant/alias denial, revision change, six- and four-slot updates preserving Inventory/COGS, exact retry and stale account mapping; no merchant writes.
- Chromium eight-slot responsive Owner Chart suite 8/8 PASS (including original-document custody regression) and TypeScript PASS.
- This only prepares settings. COGS posting still requires independently verified original stock movement/acquisition source and sale-specific valuation. Do **not** book unknown cost as zero or claim full audited P&L.

## Production release — verified
- Nonforce Main feature commit `2d744e546868e937df25cf3700c92e95fc2c9732`; Docker Web/API and TypeScript PASS. Exact deployed image `ozzyl-billing:gl05j-cogs-2d744e54-20261205`, independent inspect healthy.
- GL266 Owner-socket dry-run/admission PASS: SHA256 `9cf5fa0d0d1f4f84ab1ed94d11d530fc96c45298440ae5d0ffecd2e063dd5ff3`; GL04G's authentic GL265, prior 251 receipts unchanged; new **252/252** receipts. Existing forced RLS and forbidden generic app table DML unchanged, only narrow authenticated Owner configuration function granted. No financial source posting was enabled; PostgreSQL container unchanged.
- App-only dry-run/release PASS; prior 37 Compose overlays retained and only app image replaced, public Storefront parity and anonymous Owner mapping endpoint HTTP401, existing paired restore evidence reused. Canonical `ops/releases/gl05j-cogs-2d744e54.image.yml` and stable `/data/pos/ozzyl-gl05j-cogs-2d744e54-release.yml`; prior live image available for rollback.
- Shared Web/Capacitor Android debug **v34** (versionName `1.2.31-inventory-cogs-mapping-qa.20261205`), Vite build, Capacitor sync, portable settings, package preflight and offline Gradle debug **BUILD SUCCESSFUL**. Debug APK SHA256 `db351fff428d1473a2eb711852440c43562e169d237b24f4242360a8529f63df`. No physical install, production signing, or merchant financial data writes claimed.

