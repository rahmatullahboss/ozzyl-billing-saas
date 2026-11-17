# G16 — Independent PostgreSQL / Chromium / Android QA, A00 source HOLD

**Date:** 2026-11-17 (Asia/Dhaka)
**G16 exact source:** task/g16-real-location-ledger-20261117 @ a1893a9d396daf304dd7ca570229093ccd5c3885
**Current A00 baseline:** integration/a00-non-electronics-final-20261116 @ 863ece636451990b65266fcbf7c46edc2bf3640d
**Status:** INDEPENDENT G16-CANDIDATE QA PASS / FULL A00 INTEGRATION AND PRODUCTION RELEASE HOLD.

## Executed independent QA

Tests were actually run from /data/pos/ozzyl-g16-real-runtime-20261117, not assumed from the agent's handoff:

- **Real PostgreSQL 18:** Started one labeled disposable Docker container bound to 127.0.0.1:55580 with database g16qa. Ran npx tsx scripts/g16-pg18-runtime-qa.ts. **22/22 PASS**, actual 72 registered base migrations and candidate unnumbered G16 SQL applied only inside disposable QA DB. Covers restricted non-superuser executor, FORCE RLS and cross-shop, owner/cashier grant and revocation, transfer approval, reserved-stock dispatch, concurrent dispatch, 2-way partial receipt, quarantine, return-to-origin, rollback, and immutable stock provenance.
- **Chromium:** node scripts/g16-chromium-ui-qa.mjs: **5/5 PASS**. Owner/Cashier branch workspace, grant/approval controls, idempotency and narrow Capacitor viewport. API mocked, not full authenticated E2E.
- **Pure/bridge tests:** npx tsx --test tests/g16-branch-warehouse-contract.test.ts tests/g16-location-transfer-guards.test.ts tests/app-location.test.ts tests/native-api-bridge.test.ts: **55/55 PASS**.
- **Android native instrumentation:** Prior AVD on emulator-5560 had app versionCode 11, G16 debug APK versionCode 10; installing there would clobber another agent's app. Created a NEW unique Android 15 google_atd/x86_64 AVD ozzyl_g16_a00_qa_20261117 on emulator-5562 without touching emulator-5560. Booted sys.boot_completed=1. Executed ANDROID_HOME=/opt/android-sdk OZZYL_ANDROID_QA_EMULATOR=emulator-5562 npm run mobile:android:qa against G16 task worktree. **ANDROID_QA_PASS, 9/9 device instrumentation**: cookie persistence 2, native session transport 1, PDF cache grant 1, camera/keyboard 1, startup login/read-only API 1, guest invoice WebView/route/document-picker 3. This is a GENERAL mobile smoke, NOT G16 branch transaction E2E.
- Stopped/remov​ed temporary PG18 QA container. Killed emulator-5562 and deleted only the unique AVD created for this check. Original shared emulator-5560 still online and unaffected. No production DB, feature flags, main or G16 task source modified.

## Critical release blockers still present

1. G16 physical count SHADOW-to-ACTIVE cutover and original reservation provenance are not completed.
2. Existing sale, checkout, delivery, void, refund, partial return, PO/GRN, supplier return, damage, pharmacy, pack, warranty/exchange and cash-shift writers are NOT all safely bound to G16 location ledger. ACTIVE shop legacy-stock fencing deliberately fails closed. Never merge an unqualified G16 stock change into A00 or live.
3. Missing real authenticated two-branch Fastify+PostgreSQL+React+Android branch/transfer/checkout cross-race and actual branch-wise money conservation.
4. Candidate G16 SQL remains UNNUMBERED; approved 087+ numbering, cross-installation checksum history, restricted executor grants, exact A00 combined schema/RLS and restore/failback proof are pending.
5. Production physical hardware, merchant approval and independent Finance/Security owner signoff pending.

**Integration decision:** Hold full G16 source from A00 until the real stock-writer and finance cutover are implemented, reconciled and independently tested. The passing standalone G16 kernel is useful evidence, not proof that an ACTIVE shop can safely transact.
