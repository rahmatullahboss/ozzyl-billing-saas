# GL-05BX — Source-pinned Production release of GL05BW

**Date:** 2026-12-12. **Exact Production parent:** `c7deb8b96c36ce54b24b1c83d42e650e56ea93a7`, image `ozzyl-billing:gl05bu-ap-source-integrity-20261212`.

The already-merged functional Main commit `8aa054b4` extends the Owner Supplier AP Source Integrity scan to **10,000** Receipts and **10,000** Payables. Current Main contains other concurrently developed features; **DO NOT deploy Main directly**. GL05BX sources only these exact five changed functional/test files from commit `8aa054b4` on the exact known live GL05BU source. It inherits the prior image and copies only newly compiled API and Web distributions.

## Safety contract

- No new PostgreSQL migration, schema DDL, inventory/source writes, finance journals, settlement claims or role grants. Production remains canonical 299 and Supplier AP financial posting remains **NO_GO**.
- Require Healthy exact GL05BU parent, Healthy PostgreSQL, same 299 migration count and existing SQL300 SHA-256 receipt, current DB Compose hash and runtime security parity. Original historical app Compose hash is not recoverable; a no-secrets runtime-parity app-only overlay preserves existing env, host-security options, volumes, network and localhost port.
- Require recent encrypted R2 DB+private-media paired backup and independent restore marker, exact Finance table row counts unchanged, denied generic app journal INSERT/SELECT/EXECUTE, preserved private AP functions and disabled commercial pharmacy authorization.
- Preflight `node scripts/gl05bx-runtime-parity-app-release.mjs preflight` performs **no production changes**. Guarded cutover requires `GL05BX_APPROVED_APP_REBASELINE=YES node scripts/gl05bx-runtime-parity-app-release.mjs app`; compare runtime state again before cutover, and rollback to GL05BU if any post-cutover check fails.
- Independent live acceptance checks: expected image/tag/source SHA, app/DB health, HTTP /api/ready 200, anonymous new and existing Owner API HTTP401, active Web asset shows 10,000 capacity, schema+finance rows unchanged, canonical Source-to-GL audit remains exit 2/NO_GO.
- Local QA: full Fiscal Chromium, TypeScript, production Web/API build and new aggregate tests. Actual query read-only executed on Production PostgreSQL without writing; empty source returns NO_RECORDED_AP_SOURCE, not certified.

## Business boundary

A complete match of recorded Purchase Receipts and Payables confirms only source linkage. It does **not** prove independent merchant accounting approval, journal readback/audit, cash drawer close or external bank/mobile payment disbursement. No fabricated data is permitted. **Financial Posting NO-GO** until genuine financial sources and independent approvals are available.

## Execution result

To be filled from the actual guarded preflight and cutover. A built image or successful preflight must not be labeled live before exact runtime read-back.
