# Agent13 F6/G20 P0 — 14 November backup failure, verified source repair / recovery **HOLD**

**A00 integrated source baseline:** `62a78f9d446acce31659e363f24290884598d9e1`.  
**Agent13 reviewed source/tests SHA before handoff docs:** `3be1afd275130122d857be25bdf8f1e280732a62`.  
**Task branch:** `task/agent13-g20-backup-065-preflight-20261114`.  
**Status:** **HOLD**. No new independent encrypted R2 paired recovery certificate exists.

## 1. Actual failure stage and causal source mismatch

The **real 03:25 UTC backup cron** currently runs `/data/pos/ozzyl-billing-release-auth064-20261112` at Git SHA `e795f908943c0265c61003b20d0b810401b6083d`, not the reviewed A00 source. The **14 Nov** operator log records `/usr/bin/node` exit 1 in `backup-offsite.mjs:39`, the invocation of `scripts/pilot-restore-check.mjs`. This command runs **after** the DB ciphertext is uploaded and downloaded from R2 and its SHA256 compared, and **before** the private-media backup command. Thus the run failed on *database restore verification*, not on the application DB or media-upload step. An old combined marker for 13 Nov remains the newest.

**Confirmed source incompatibility:** actual cron `pilot-restore-check.mjs` is a 064-era validator; its disposable database role bootstrap does **not** create `ozzyl_coupon_writer`. Production applied `065_g11_coupon_financial_ledger.sql` on **2026-11-13 09:58:46 UTC**, after the prior 03:25 backup. Migration 065 contains coupon-table GRANTs to that restricted PostgreSQL role. Because `pg_dump` excludes cluster-global role definitions but retains table ACLs, and the cron restore uses `pg_restore --exit-on-error` **without** `--no-acl`, the current dump cannot be correctly restored without that role bootstrap. The approved A00 source already added the missing role. This deterministic compatibility problem is confirmed from the real cron source and live migration timeline.

**Evidence qualification:** the legacy wrapper suppressed the child's detailed stderr; the literal `pg_restore` error text was NOT independently captured. Do not claim another hypothetical exception or weaken the restore ACL check.

Also, scheduled `backup-offsite.mjs` lacks the reviewed `G11_PAIRED_R2_BACKUP_V2` receipt contract, so restoring the role alone would not align the current cron runner with A00's recovery proof.

## 2. Available archive and live evidence

- Read-only local encrypted-file inspection found **one 14 Nov 03:25:02.114 UTC archive**, size **665,213 bytes**, envelope `OZZYLB1!`, Unix permissions `0600`, and calculated a full SHA-256 (redacted certificate contains only prefix `6ce68afb510c`). No key read, no decrypt. By the wrapper's call order, the run passed its own R2 DB upload/download ciphertext-hash gate before the restore stage; **this is not an independent R2 GET/provenance certificate**.
- Last successful completed DB+private-media marker: **2026-11-13 03:25:01.465 UTC**, reporting one media object and one active DB reference. As of **2026-11-14 06:29:34.742 UTC**, marker age **97,473 seconds (27h 4m 33s)**. This is not measured achieved RPO.
- Live read-only PostgreSQL: v18.6, 61 applied migrations, 065 applied; `archive_mode=off`, WAL archived count zero, replication slots zero. **PITR NOT AVAILABLE.** No configuration changed.

## 3. Targeted source change — no new backup system

Added:
- `scripts/a13-backup-executor-policy.mjs` — pure safe classification, cron and source-drift rule, validates coupon-065 bootstrap and DB/private-media receipt parity.
- `scripts/a13-backup-executor-readonly.mjs` — opt-in, read-only actual cron/source/log audit with no env/secret file reads. It returned `SCHEDULED_SOURCE_DRIFT_HOLD` as expected.
- `tests/a13-backup-executor-policy.test.mjs`, `tests/a13-backup-diagnostics-source.test.mjs` — fail-closed regression on 065 role, unsafe ACL bypass and paired archive receipt.
- Minor additive change to **existing** `scripts/backup-offsite.mjs`: return static, sanitized stage-specific process failures; never print subprocess stderr, tokens, object keys or command arguments. Original AES-256-GCM, R2 PUT/GET and SHA256, `pilot-restore-check.mjs`, private-media independent restore, count/reference check, and joined receipt gates remain unchanged.

**Do not re-implement `pilot-restore-check.mjs`: A00's reviewed source already contains `ozzyl_coupon_writer`.** No SQL migration, cron, production executable, encrypted key, media path, backup retention or R2 object was altered.

## 4. Fresh exact-source QA

| Evidence | PASS | FAIL | SKIP |
| --- | ---: | ---: | ---: |
| Combined F6/CP88 + A13 diagnostic unit/source tests | 42 | 0 | 0 |
| Mock Chromium checkout lost-response/key replay | 2 | 0 | 0 |
| Backup watchdog + operational regression | 18 | 0 | 0 |
| TypeScript + Web/API build | PASS | 0 | 0 |
| Actual recovery acceptance gates | **0** | **3** | **6** |

The three **actual recovery** failures are old scheduled checkout/source, absence of a fresh completed joined encrypted backup and inactive continuous PITR. The six SKIPs are genuine R2 paired read-only restore, restored checksum upgrade/replay, restored role/auth/RLS/finance/stock/WebP certification, physical COMMIT socket cut/financial exactly-once, measured achieved RPO/RTO, and safe app-only failback.

With exact source opt-in, the existing CP88 and F6 runners both exit at their **non-CI/clean-source safety guard** before R2 access or disposable PG18 creation in this execution environment. Do not unset `CI` or `GITHUB_ACTIONS`, force a clean status by deleting files, borrow production credentials, or replace those tests with mocked PASS receipts.

**Achieved RPO:** unmeasured. **Full authenticated application RTO:** unmeasured. **Failback time:** unmeasured. Backup marker age is *not* achieved RPO.

## 5. Approved operator and A00 integration order

1. **Source review:** A00 reconcile this task branch against its latest integrated SHA; review only the 5 targeted source files, preserving the existing 065 role fix, historical immutable migrations, coupon financial writers, and all other agents' changes. Do not blindly merge `main` or deploy a task SHA.
2. **Select the existing approved backup operator checkout:** In an authorized genuine **non-CI** production operator environment, prepare a new clean exact-reviewed release checkout. Verify source commit and both backup helper SHA256 hashes, single 03:25 UTC cron, same protected env and logs realpaths, private media mount, and unchanged watchdog/other cron entries. Do not read or copy protected secrets into documentation. The scheduled 064 checkout is not suitable for post-065 recovery.
3. **Operationally repair the existing daily backup runner:** use the reviewed A00 `pilot-restore-check.mjs` with six restricted role bootstraps and its current `backup-offsite.mjs` paired V2 contract (with these optional sanitized diagnostics). Retain `pg_restore --exit-on-error`, original ACLs, all AES/GCM and object SHA checks. Do not use `--no-acl` or weaker customer/media reference checks.
4. **Produce a NEW real joined archive under normal approved backup operations**, not via recovery QA: from that approved checkout execute the existing `node --env-file=.env.production scripts/backup-offsite.mjs`. This existing, approved **backup** workflow may do R2 PUT only with operator authorization; the **recovery QA** workflow must never do R2 PUT/DELETE. Verify a unique complete `OFFSITE BACKUP PASS` AND matching `G11_PAIRED_R2_BACKUP_V2`, two SHA256s, matching timestamps, active-media references and independent restored disk bytes. If any check fails, remain HOLD.
5. **Only after a real fresh joined backup succeeds**, A00/authorized operator may move the *one* daily cron target to that verified release checkout using the repository's existing guarded backup-cron alignment pattern (the historical `auth064-align-backup-cron.mjs` is pinned to `e795...` and must not be blindly run for 065). Preserve every unrelated cron entry, watchdog, schedule, env realpaths and logs; verify exact installed crontab after update. The new read-only A13 preflight should become SOURCE-MATCH and find a fresh joined marker.
6. **Independently certify recovery in a clean genuinely non-CI QA checkout**: existing CP88 runner uses read-only R2 List/GET, AES-GCM authenticated decrypt, disposable PG18, real original 061→065 historical checksums, canonical 066→069 forward apply, full 65-ledger and zero-apply replay, six role attributes/effective ACLs/FORCE RLS, Owner/Cashier two-shop auth, money/stock fingerprints and actual WebP on-disk SHA. Guarded F6 runner plus physical PostgreSQL COMMIT ACK socket interruption must show original-key readback, concurrent identical-key dedupe, mutated-body denial, and no extra invoice/payment/stock event. Never count synthetic ACK-loss as physical socket-failure certification.
7. **Recovery SLO and failback:** time authentic archive creation through full authorized business readback and traffic cutover (RPO/RTO), perform a *separate* app-image-only failback rehearsal on an isolated deployment preserving the newest committed DB events. Do not overwrite production financial data with an older backup. PITR remains unavailable until separate approval for a PostgreSQL physical-base-backup/WAL strategy; **do not change `archive_mode` in this task**.

**Production verdict: HOLD.** A00 must independently verify real on-machine evidence before any release/GO. Machine-readable redacted evidence: `docs/A13-G20-BACKUP-065-RECOVERY-HOLD-20261114.json`.
