# GL-05BU — Controlled pinned Production release of GL05BT

**Date:** 2026-12-12. **Exact current Production parent:** `4a3c3053f512f583b388e9af3e80321497e361d2`, image `ozzyl-billing:ops04-pharmacy-readiness-20261212`.

## Bounded change / source pinning

GL05BT Owner Supplier AP Source Integrity has already been merged to Main in `56980afd`. This release **does not deploy the whole new Main**, which may include ERP and pharmacy changes not present in the currently running image. Instead, it starts from the exact live OPS04 source and copies only:

- `src/retail/gl-chart-routes.ts` (one Owner-only read-only GET route)
- `src/retail/gl-supplier-ap-source-census.ts` (bounded 100-row receipt ↔ payable source check)
- `web/retail/GLSupplierApReadiness.tsx` and `web/retail/GLSupplierApSourceIntegrity.tsx` (Owner-only UI)
- `browser-tests/gl-fiscal.spec.ts` and `tests/gl05bt-supplier-ap-source-census.test.ts` (QA)
- dedicated `GL05BU` Dockerfile, source-delta-allowlisted release gate and this contract.

The candidate image inherits the currently live `ops04-pharmacy-readiness` image and replaces only newly compiled Web and API artifacts. It must be built with the same inventory Web feature flags as its parent (`VITE_ENABLE_G07_CYCLE_COUNT=true`, `VITE_ENABLE_G08_PRODUCT_VARIANTS=true`), preserving disabled pharmacy authority. No new SQL, tenant source DML, grants, journal posting or account mapping mutations.

## Mandatory app-only preflight

The guarded release script verifies:

- candidate source SHA, inherited image runtime configuration/labels, and unchanged healthy Production parent image;
- PostgreSQL currently schema **299**, source `SQL300` exact checksum, RLS and denied app journal functions/grants;
- historical PostgreSQL Compose hash unchanged, current app runtime parity and overlay-only image difference (no unrelated services), preserved runtime environment and host security, localhost-only port and private mounts;
- successful recent **encrypted R2 DB and private media backup with verified isolated restore marker**, no secret literals in overlay;
- finance table row counts before/after; anonymous Owner mapping, receipt, reconciliation and new source-integrity endpoints must all return 401; readiness HTTP 200 and existing commercial features unchanged.

Only explicit gated app-only cutover may change Production; rollback must restore the healthy OPS04 parent if any check fails. Any concurrent OPS04/PG image or schema change stops the release.

## Financial admission remains NO-GO

Source Integrity reports recorded Receipt–Payable links/mismatches only (full scan for 0–100, explicit overflow otherwise). It does **not** verify bank/mobile/cash payout, independent account mapping approval or journal/audit provenance. Real Production Supplier AP source, Payable and mapping are still absent as of this candidate. No financial posting authorization is requested or added.

## Execution receipt

Local TypeScript, focused unit/browser and build results belong to the same pinned source. A preflight PASS is not a deployment. Production LIVE must be independently established by current Docker image SHA, new route anonymous 401, active Web asset inspection, finance/source rows unchanged, and final health.
