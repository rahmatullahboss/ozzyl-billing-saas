# A00 G16 source reconciliation — isolated review candidate (2026-11-18)

**Disposition: DRAFT / RELEASE HOLD.** This is a source-only review branch, NOT a production migration, app rollout, warehouse activation or authorization to merge GitHub main.

## Source lineage

- A00 parent: `integration/a00-commerce-latest-parent-20261117` at `8f19bba18461716df09f3bacf9bba283d90ca9e2`.
- G16 owner task: `task/g16-real-location-ledger-20261117` at `11f65ee5170bacab7005671486cd0cf0008ad283`.
- Isolated review branch/worktree: `integration/a00-g16-source-review-20261118`, `/data/pos/ozzyl-a00-g16-preflight-20261118`.
- The merge retained both A00's G13 evidence route, EMI/customer callback and G16's separately feature-flagged navigation/routes. Four textual conflict files: `src/app.ts`, `web/MobileAppNavigation.tsx`, `web/main.tsx`, `web/retail/app-location.ts`.
- G16 SQL remains **UNNUMBERED and unregistered**; all existing A00 migration filenames/checksums remain unchanged. Its `SHADOW` staging does not authorize `ACTIVE` stock cutover.

## Real integration incompatibility found and contained

Before reconciliation, isolated combined PostgreSQL 18 applied **87 existing migrations** plus unnumbered G16 SQL, then passed 15 G16 cases and failed at canonical LOSS stock movement:

`42501 permission denied for table electronics_product_profiles`, inside `electronics_physical_serial_count_guard()` on `catalog_products`.

A00's new Electronics/Serial trigger reads a profile's `serial_tracking_enabled` and, if tracked, counts states of `electronics_serial_units`. G16's independent non-superuser executor previously lacked those read permissions. It must not receive broad table access or any serial/IMEI identifiers.

The unnumbered G16 SQL candidate now conditionally grants **only**:
- `electronics_product_profiles(shop_id,product_id,serial_tracking_enabled)` SELECT;
- `electronics_serial_units(shop_id,product_id,state)` SELECT.

Those two tables are optional on the G16 source branch's older 72-migration baseline; when only one is installed, the candidate fails closed. When present, both require PostgreSQL **FORCE RLS** before any grant. There are no serial_number/serial_key SELECT rights, no electronics DML rights, no additional generic `ozzyl_app` grants, and no invoice/payment permissions.

## Exact isolated QA performed

- `npm ci`: PASS.
- `npm run typecheck`: PASS.
- `npx tsx --test tests/g16-branch-warehouse-contract.test.ts tests/g16-location-transfer-guards.test.ts tests/app-location.test.ts tests/native-api-bridge.test.ts`: **55/55 PASS**.
- `node scripts/g16-chromium-ui-qa.mjs`: **6/6 PASS**, mocked React UI; not authenticated HTTP.
- Synthetic PostgreSQL 18: `npx tsx scripts/g16-pg18-runtime-qa.ts`, disposable labeled `g16-a00-disposable`, loopback 55580, isolated `g16qa`: **24/24 PASS**, 87 original migration apply and unnumbered G16 candidate. Covers narrow Electronics trigger reader, RLS, permissions, transfers, reservations, concurrency and legacy-shop fallback. QA container stopped after successful execution.
- Targeted existing stock, order, MUS selling and electronics-serial test files: PASS, exit 0.
- `npm run build` Web/Vite and Fastify/API: PASS.
- `git diff --check`: PASS.

## P0 release blockers remain

1. G16's existing checkout, purchase/GRN, reservation, handover, partial return, damage, cycle count, pharmacy/batch and warranty/serial effects have **not** all been migrated to a single reconciled location-ledger writer. The ACTIVE fence correctly blocks unconverted writers. This candidate is not functional ACTIVE G16.
2. Real opening count, outstanding reservation origin/watermark and authenticated branch-aware cash/collection/refund attribution remain unproven. No reattribution of old shop history.
3. MUS BOX/CARTON physical serial/IMEI conversions, distribution to a branch, invoice delivery and refund remain fail closed/pending specialized integrated QA.
4. No signed global migration namespace/forward SQL, all-installation read-only ledger audit, combined full-application security/finance certification, actual Android + printer/scanner hardware, or release restore/failback proof on the final source.
5. **No** main merge, production SQL, finance posting, provider activation or deploy. Keep `OZZYL_G16_RUNTIME_ENABLED` and `VITE_G16_BRANCH_UI_ENABLED` default OFF and shop G16 authority LEGACY.

A00 must review this exact review candidate and nominate the single canonical stock/finance writer before any production release.
