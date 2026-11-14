# A13 F6/G20 P0 — independent recovery certificate **HOLD**
  
**Observed:** 2026-11-14 04:02:34 UTC (10:02:34 Asia/Dhaka).  
**A00 integrated baseline:** `c1325657a2c19eda6fd2d2e9543dfd5a701862fb`.  
**Task branch:** `task/agent13-f6-g20-recovery-evidence-20261114`.  
**Execution verdict:** **HOLD — no archive-based recovery certificate issued.**  
This is a redacted operator evidence record, *not* a positive restore or production release certificate.

## Fresh checks performed

- **Real read-only live PostgreSQL:** PostgreSQL 18.6, `wal_level=replica`, `archive_mode=off`, 0 archived WAL segments and 0 replication slots. No PITR guarantee.
- **Immutable historical source parity:** 61 live `schema_migrations` names/checksums through `065_g11_coupon_financial_ledger.sql` matched the 65-file A00 SQL source via strictly `BEGIN READ ONLY`; four forward candidate migrations 066–069 are pending on the live DB. **Does not prove an encrypted archive restore.**
- **Real live ACL observation:** 6 named restricted NOLOGIN/non-superuser/non-BYPASSRLS groups; ordinary `ozzyl_app` is member of none. 23/23 base tables have FORCE RLS. Generic app INSERT on sessions/users/Consent events and direct Coupon redemption INSERT are denied. **Does not certify restored Owner/Cashier authenticated route behavior.**
- **Backup log observation:** Most recent matched successful joined marker `2026-11-13T03:25:01.465Z`, one private-media object and one active DB reference reported. At `2026-11-14T04:02:34.294Z`, its age was **88,652 seconds (24h 37m 32s)**. This is **observed marker age, not achieved RPO**. Log mtime advanced to `2026-11-14T03:25:32.281Z`, but no newer complete joined PASS marker was found; subsequent lines include a generic backup step with nonzero exit. Do not assert an error root cause without protected operator logs.
- **Local test suite on exact A00 source:** F6/CP88 focused **34 PASS, 0 FAIL, 0 SKIP**; mocked Chromium original-key recovery **2 PASS, 0 FAIL, 0 SKIP**; `test:ops` **18 PASS, 0 FAIL, 0 SKIP**; TypeScript and Web/API build PASS with nonfatal Vite warnings. The 54 test cases are source/mock/ops QA, **not live R2 or restored PG evidence**.

## Genuine execution blockers

1. Attempted `CP88_R2_QA_READONLY=YES CP88_EXPECTED_SHA=c1325657a2c19eda6fd2d2e9543dfd5a701862fb node --env-file=<protected production env> scripts/cp88-r2-joined-media-restore-qa.mjs`. The existing guard rejected this connected execution session with `CP88 exact clean SHA + local-only R2 read opt-in required`. **No R2 List/GET, decrypt, PG18 restore or media-byte verification occurred.**
2. Attempted `A13_F6_PG_QA_LOCAL_ONLY=YES A13_F6_EXPECTED_SHA=c1325657a2c19eda6fd2d2e9543dfd5a701862fb node --import tsx scripts/agent13-f6-pg18-qa.mjs`. The existing guard rejected execution with `A13_F6_DISPOSABLE_LOCAL_OPT_IN_REQUIRED`. **No new disposable PG18 test database or socket interruption occurred.**
3. The connected QA checkout has an untracked `node_modules` link. A *separate clean exact-source QA checkout* is needed even after authorized non-CI access is available; never weaken or bypass `git status --porcelain` and the CI/source guards.

No environment variables, CI guard, production roles, PostgreSQL configuration, crontab, production database, R2 objects, physical media or live Docker image were changed.

## Acceptance tally (real recovery gates, independent of local source tests)

| Gate | Result |
| --- | --- |
| Authentic paired encrypted R2 archives; independent PG18+WebP disk SHA-256 restore | **SKIP — guard blocked** |
| Real restored 061/065 immutable ledger → 069, 65 final and 0-apply replay | **SKIP** |
| Restored six roles, effective ACLs, FORCE RLS, Owner/Cashier and money/stock fingerprints | **SKIP** |
| Real PostgreSQL TCP COMMIT ACK loss and identical-key invoice/payment/stock exactly-once | **SKIP** |
| Achieved RPO and full service-level RTO measurements | **SKIP** |
| Safe app-only rollback/failback rehearsal without discarding newer financial entries | **SKIP** |
| Continuous PITR availability | **FAIL: archive_mode=off, no archived WAL** |

**Counts:** acceptance PASS **0**, FAIL **1**, SKIP **6**. Source-only tests PASS **54**, FAIL **0**, SKIP **0**.  
**Measured achieved RPO:** **N/A**. **Measured end-to-end RTO:** **N/A**. **Measured failback duration:** **N/A**. Backup marker age is *not* an achieved RPO metric.

## A00 approved operator path

1. Use an explicitly approved **genuine non-CI**, private, clean local workspace at the exact reviewed candidate SHA and coordinate test resources. Do **not** clear/spoof `CI` or `GITHUB_ACTIONS`; do **not** relax the clean-source guard or use a dirty shared QA checkout.
2. Inspect secure backup operator logs for the 14 Nov nonzero exit. Choose the most recent successful genuine joined DB/media R2 pair. Use permitted **read-only** List/GET and existing protected decryption key; do not back up, upload, delete or alter production as part of this investigation.
3. Run the existing CP88 restored-prefix and joined-media verifier unchanged. Require actual R2 encrypted object provenance, AES-256-GCM authentication, verified restored historical ledger through 065, candidate 65 final + 0 applied on replay, six effective NOLOGIN/ACL properties, restored DB financial/stock hashes and private WebP disk SHA-256. Capture a **redacted, exact-SHA receipt** only after actual PG18 and media restore; no data rows, credentials or object keys in the public handoff.
4. Run the existing disposable F6 runner against isolated PG18, and separately exercise an actual network/socket interruption during `COMMIT`. Its current deterministic post-COMMIT acknowledgement injection alone is **not proof of physical socket loss or exactly-once financial checkout**. Prove matching-key recovery for real invoice, payment and stock writes, plus concurrent replay, changed-body denial and cross-tenant denial. If the necessary physical-socket harness is missing or uncertified, keep HOLD.
5. Measure archive timestamp-to-cutover data-loss window, component and full authenticated-application recovery durations, Owner/Cashier private-media and receipt/print readback, and a controlled image-only failback. Never replace newer financial rows from an older backup. `archive_mode=off` means arbitrary timestamp PITR is currently unavailable; any WAL strategy needs separately approved planning/testing, not an incidental production config change.
6. A00 must independently review latest source ancestry, protected changes and app/mobile regression, then decide integration and production release. **This task does not authorize merging, live SQL, R2 writes or deployment.**

Machine-readable redacted status: [`docs/A13-F6-G20-RECOVERY-HOLD-EVIDENCE-20261114.json`](./A13-F6-G20-RECOVERY-HOLD-EVIDENCE-20261114.json).
