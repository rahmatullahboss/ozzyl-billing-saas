# OPS-01 — SQL275 production admission (2026-12-06)

**Status: SQL275 SCHEMA_LIVE; Owner Settings runtime and merchant activation still pending.** Exact Main source before task: `dea8d3d11083309582f35eaed2603e7f674b5399`. Admission script commit: `a30b9093ae8d02a8def7635cd6995bdaf48ed593`. Existing isolated PG18 261/261 and Owner/API/browser evidence reused from [Owner Settings implementation](POS-OPS01-G07G08-OWNER-SETTINGS-SQL275-20261206-BN.md). No new SQL migration or historical SQL edit.

| Local production host evidence | Result |
|---|---|
| Source checksum for SQL275 | `dd673238a49df900978c857d88b0f8594fd12bcc6cd6b4bf28a714b52fec702e` |
| Source manifest prefix, 260 historic receipts/checksums | PASS |
| Existing encrypted DB + private-media recovery marker | Fresh, 2026-12-06 03:25:01.950 UTC |
| Node 22 syntax check | PASS |
| Initial strip-only invocation | Failed on existing TS parameter property; Node 22 transform-types invocation below PASS |
| Guarded read-only dry run | SQL275_ADMISSION_DRY_RUN_PASS |
| Transactional owner-socket migration | SQL275_ADMISSION_PASS, ledger 261, canonical migration lock |
| Postflight, separate read-only invocation | SQL275_ADMISSION_VERIFY_PASS |
| Three new tables ENABLE/FORCE RLS, app direct writes denied, command only restricted role, PUBLIC denied | PASS |
| Preferences/events/commands initially empty at transaction commit | PASS |
| Same PostgreSQL container, existing GL05Y app healthy | PASS |
| Existing read-only OPS07 probe | G07_G08_PRODUCTION_DISABLED_CONFIRMED; health 200, anonymous catalog 401, G07/G08 404; flags unset |
| New login, secret, runtime configuration, shop activation, financial posting | None |

Repeatable script: `node --experimental-transform-types scripts/ops01-sql275-owner-socket-admission.mjs --dry-run` (pre-admission), `--verify` (post-admission). The actual apply used `OZZYL_SQL275_ADMIT=YES` and `--apply`. Verify-only allows later canonical receipts if source contains them. Do not repeat apply after receipt exists.

**GL05Z handoff:** SQL275 prerequisite now installed at the exact checksum. SQL276 itself not applied by this task; A00/GL05Z contributor must re-run its guarded dry-run on the current source, then its own migration/image rollout. Do not skip or duplicate any receipt.

**Remaining:** separately provision a least-privilege login for the existing `ozzyl_commerce_capability_writer` role, configure protected `COMMERCE_CAPABILITY_DATABASE_URL`, deploy source-pinned settings runtime without enabling any shop, then activate only verified selected pilot UUIDs and run authenticated E2E. No live merchant or hardware acceptance claimed. [Issue #28](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/28) stays open.
