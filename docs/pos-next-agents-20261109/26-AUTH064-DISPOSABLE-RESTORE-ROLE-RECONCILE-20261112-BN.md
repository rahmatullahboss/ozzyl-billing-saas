# Ozzyl Billing — Auth064 disposable PostgreSQL restore and scoped BLE QA

**Date:** 12 November 2026 (Asia/Dhaka)
**Scope:** Non-production verification fix only; no production code, migration or financial rule changes.

## Problem reproduced

The Auth064 source has 60 canonical migration files. The existing isolated `verify-retail-qa.ts` created a disposable PostgreSQL database, migrated 60/60 with replay 0, then failed restoring a snapshot into an independently started PostgreSQL 18 container:

`pg_restore: role "ozzyl_dealer_platform" does not exist`

PostgreSQL `pg_dump` includes database RLS policy declarations referring to cluster-global roles but does not export the role objects themselves. Immutable migrations 038, 057, 061, 062 and 063 created five NOLOGIN groups. No stored credentials or ordinary application role membership should be copied to a QA restore.

## Scoped fix

`scripts/verify-retail-restore.ts` now reads and validates all five known group role attributes from the **isolated source** cluster and refuses unsafe LOGIN/SUPERUSER/CREATEDB/CREATEROLE/BYPASSRLS/REPLICATION state or an `ozzyl_app` membership. The script recreates only those exact NOLOGIN groups (with their verified INHERIT/NOINHERIT attributes) **inside the disposable, network-isolated PostgreSQL 18 restore container**, then uses the existing strict `pg_restore --no-owner --no-acl --exit-on-error` operation.

It compares the source vs restored group role metadata, original 28-table fingerprints, existing 22-table FORCE RLS flags, *all* source/restored `pg_policies` definitions, and financial expense balance integrity. The output explicitly says `aclRestorationVerified:false`, `offsiteBackup:false`, `productionCopy:false`; this is not an R2 or production backup certification.

`scripts/verify-retail-qa.ts` adds the strictly allowlisted `OZZYL_RETAIL_BROWSER_QA=ble` mode to run the new, actual-controller synthetic BLE browser test without signup. It preserves the historical authenticated `browser` mode, which still fails under Auth064 account-write containment; no test or security gate is silently skipped by relabelling a full-suite PASS.

## Verified execution

Command: `OZZYL_RETAIL_BROWSER_QA=ble npx tsx scripts/verify-retail-qa.ts`.

Results:
- Disposable PG18: 60 migrations applied, 0 on second run, ledger 60 PASS.
- Restored local snapshot: **PASS**, 28 table fingerprints, 22 RLS tables, five permission roles and source/target RLS policy definitions identical, expense integrity PASS.
- Chromium synthetic BLE actual controller: **1/1 PASS**.
- `npm run typecheck`: PASS.
- `npm run build`: PASS.
- `npm run test:ops`: **18/18 PASS**.
- `node --import tsx --test tests/cp80-forward-only-migrations.test.ts`: **6/6 PASS**.
- `node --test tests/cp88-current-main-namespace.test.mjs tests/cp88-media-restore-evidence.test.mjs tests/cp88-local-only-guard.test.mjs`: **15/15 PASS**, updating the outdated hardcoded 55-count source assertion to 60 and pinning the exact 056–064 suffix.
- `node --import tsx --test tests/a00-055-release-readiness.test.mjs`: **12/12 PASS**, retaining the old 055-only gate's fail-closed refusal of the newer source.
- `node --test tests/auth064-disposable-restore-contract.test.mjs`: **3/3 PASS**.

The general historical signed-in Bluetooth test on `OZZYL_RETAIL_BROWSER_QA=browser OZZYL_RETAIL_BATCH=6` remains **FAIL** under Auth064: public signup is intentionally disabled, so Mailpit does not receive a verification email. That historical test failure must not be hidden. The new isolated `ble` mode is a focused, independent alternative; it is not a substitute for full 14-case physical UAT.

## Release boundary

No production DB migration, credentials, Docker app restart, R2 mutation, merchant data, physical device, real payment, coupon consent or dealer finance activation was performed.

Last read-only observed production: Auth064 Docker container healthy, live ledger 60/60, app source `e795f908943c0265c61003b20d0b810401b6083d`. The BLE fix was merged later in GitHub source, but was **not** deployed by this QA checkpoint. The older 51-file CP89 release reader intentionally returns HOLD for 60-migration source, pending a separately reviewed 064-aware gate, exact-source independent encrypted DB+media restore, signed release/rollback window and witnessed hardware/finance tests.

Only locally generated disposable QA containers/databases are created and cleaned by the existing scripts. The new role reconstruction uses no external network or live database mutation.
