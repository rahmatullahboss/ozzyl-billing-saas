# Storefront publish controls — 2026-12-04

Base GitHub main: 338bd28d7c8a3d8822d3ef263062ff86dbf8d461.
Task: task/storefront-publish-controls-20261204.
Production observation: Demo shop had two active PCS catalog products, both storefront_published=false; origin API HTTP 200 returned products=[].

## Phase 1 (no schema change)
Owner-only bulk publish, explicit confirmation, active PCS only, tenant-scoped transaction and audit. Existing single-product publish/unpublish remains authoritative. Catalog names, prices, stock and images continue using existing public readers. No direct production SQL mutation.

## Phase 2
Shop-level auto-publish preference, default ON for new shops while public storefront itself remains OFF. Preserve existing shops' publication choices (existing shops opt in). Auto-publish only newly created eligible owner-managed catalog entries while the public store is enabled; existing items remain unchanged unless owner chooses Publish All. Cashier billing-time save-to-catalog must not silently publish. Individual product checkbox overrides new-product default; ordinary product edit preserves publication unless explicitly changed. Inactive or non-PCS cannot be published. Preserve owner entitlement, tenant scope, existing price/stock/media and order workflow. CSV/variant creation should honor shop default. Coordinate a forward migration number with A00, no historical checksum changes. Verify exact candidate with isolated PG18 owner/cashier/cross-tenant and public HTTP, browser, backup/recovery and live release gates. Never publish another merchant's items.

## Evidence
Initial candidate 7f33b7f3: PostgreSQL 18 clean apply 236/236 and no-op replay 236/236; original buyer/order and publication unit/API/role tests 6/6 PASS. A redundant rehearsal hit cluster-global role guard A00_PHARMACY_PRIVATE_ROLE_ALREADY_EXISTS. No shared role removed and no guard relaxed.

Combined source: GitHub main ddf073ce6ad04e32381beb80de9635e1c49e604b integrated, preserving its selected-product publishing and status indicators. Current source/installed ledger compared using scripts/storefront-live-ledger-readonly.ts: installed 235/235 checksums matched, no unknown/mismatched entries or prefix errors; only 250_storefront_auto_publish.sql pending. Previous 232-review pinned snapshot mismatch was a stale historical audit, not installed SQL corruption. The older audit is not modified.

Fresh dedicated labeled PG18 cluster: 236 clean applied, second migration run skipped 236, focused tests 6/6 PASS; no shared cluster changes. Original buyer/order PostgreSQL integration evidence from 7f33b7f3 reused; its fixed-port guard was left untouched. Browser mock Owner (390px) 1/1 PASS and public COD/responsive 2/2 PASS. TypeScript PASS. Existing paired encrypted R2 DB/media restore evidence and storage preflight PASS. Existing merchants remain opted out of automatic publication until they choose otherwise. No production writes at this checkpoint. Follow current 2026-12-03 owner release workflow; apply only pending forward migration and confirm readiness and rollback compatibility.
