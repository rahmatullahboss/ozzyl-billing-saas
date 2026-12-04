# Storefront publish controls — 2026-12-04

Base GitHub main: 338bd28d7c8a3d8822d3ef263062ff86dbf8d461.
Task: task/storefront-publish-controls-20261204.
Production observation: Demo shop had two active PCS catalog products, both storefront_published=false; origin API HTTP 200 returned products=[].

## Phase 1 (no schema change)
Owner-only bulk publish, explicit confirmation, active PCS only, tenant-scoped transaction and audit. Existing single-product publish/unpublish remains authoritative. Catalog names, prices, stock and images continue using existing public readers. No direct production SQL mutation.

## Phase 2
Shop-level auto-publish preference, default ON for new shops while public storefront itself remains OFF. Preserve existing shops' publication choices (existing shops opt in). Auto-publish only newly created eligible owner-managed catalog entries while the public store is enabled; existing items remain unchanged unless owner chooses Publish All. Cashier billing-time save-to-catalog must not silently publish. Individual product checkbox overrides new-product default; ordinary product edit preserves publication unless explicitly changed. Inactive or non-PCS cannot be published. Preserve owner entitlement, tenant scope, existing price/stock/media and order workflow. CSV/variant creation should honor shop default. Coordinate a forward migration number with A00, no historical checksum changes. Verify exact candidate with isolated PG18 owner/cashier/cross-tenant and public HTTP, browser, backup/recovery and live release gates. Never publish another merchant's items.

## Evidence
Both phases implemented on task candidate; 250 is provisional, pending A00 live admission. Isolated PG18 clean apply 236/236 and no-op replay 236/236, storefront unit/API/role tests 6/6 PASS; TypeScript and build PASS. Read-only scheduled paired DB/media backup freshness check PASS. Production canonical lineage check returned exit 2 (UNKNOWN_INSTALLED_MIGRATION, UNADMITTED_FORWARD_PRESENT, CANONICAL_LIVE_VS_PINNED_RAW_HISTORY_DRIFT). Do not apply migration 250 or deploy until A00 reconciles the actual installed ledger against the current canonical source and verifies applicable admission, browser and live smoke gates. A subsequent redundant clean rehearsal hit the pre-existing cluster-global role guard A00_PHARMACY_PRIVATE_ROLE_ALREADY_EXISTS before reaching storefront tests. Do not delete shared QA roles or relax that guard. The first successful disposable run remains evidence; exact final candidate needs a fresh isolated cluster for recheck. No production writes performed.
