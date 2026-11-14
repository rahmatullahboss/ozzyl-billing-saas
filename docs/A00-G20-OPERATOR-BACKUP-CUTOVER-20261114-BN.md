# A00 G20 — Final production backup operator cutover (2026-11-14)

**Verified production operations (14 November 2026):** Authorized same-VPS systemd operator at **57645113** created a fresh encrypted PostgreSQL + private WebP R2 pair, passed independent CP88 R2 GET/decrypt/restore, and safely switched the **single 03:25 UTC** backup cron to the clean source-pinned checkout. Fresh archive UTC **2026-11-14T15:02:34.837Z**; real recovery demonstrated 62→66 (4 forward migrations), 0 replay, 1 private 44,198-byte WebP and unaffected production data. The ongoing A00 **71-migration application candidate has NOT been migrated or deployed**; domain ACL and other activation gates remain HOLD. The read-only CP88 fix reuses authenticated Wrangler R2 GET and validates both ciphertext SHA-256 digests against the protected exact paired V2 receipt; no extra Cloudflare management API token is needed.

## Scope

The existing Billing production app is healthy and the live PostgreSQL ledger contains 62 immutable records: canonical through `065_g11_coupon_financial_ledger.sql`, plus separately deployed `080_product_manufacturer_barcode_aliases.sql`. The A00+Smart Pack candidate contains 67 migrations. The single verified exception for this previously deployed order is **62 → 67**, applying missing 066–069 plus additive Smart Pack 081 only; accidental 080 replay, arbitrary ordering gaps, tampered checksum and unknown SQL remain denied.

The existing 03:25 UTC backup cron (at last read-only check) still runs obsolete `ozzyl-billing-release-auth064-20261112`; its restore bootstrap lacks the Coupon 065 restricted role and the full paired V2 DB+private-media receipt. Last successful joined marker seen by read-only audit: **2026-11-13T03:25:01.465Z**. The 2026-11-14 backup stopped at pilot PostgreSQL restore verification. Child `pg_restore` stderr was unavailable; the source incompatibility is independently confirmed.

## Reviewed operator workflow

- **Sole canonical source:** `scripts/a13-g20-backup-operator-cutover.mjs`, reusing the existing `scripts/backup-offsite.mjs`, `scripts/pilot-restore-check.mjs` and `scripts/cp88-r2-joined-media-restore-qa.mjs`. There is **no second Smart Pack backup operator**; duplicate wrapper and cron tools have been retired from this review branch. No duplicate backup/restore writer or new bucket.
- **Read-only review:** `--check` checks exact reviewed source, the one Billing 03:25 UTC backup line, watchdog, shared restricted logs, protected config targets and exact same resolved `backups/production` archive directory, live healthy app and exact 62-entry production ledger. Nothing is changed.
- **Approved apply (genuine non-CI operator only):** `--apply` additionally requires exact pinned SHA and `A13_G20_OPERATOR_APPROVED=BACKUP_RESTORE_VERIFIED`, a clean checked-out approved release root named `/data/pos/ozzyl-billing-release-a00-YYYYMMDD-<8-char-SHA>`, and the existing shared production protected env/log symlinks. Do not create arbitrary credential copies. No disablement of any CI/source/security guard.
- Apply runs the **existing** encrypted DB R2 PUT/GET + independent database restore and encrypted private WebP R2 PUT/GET + actual disk-byte restore, verifies strict paired V2 hashes/count/timing, appends only authentic receipts to the existing restricted log, then independently invokes CP88 to GET/decrypt/rebuild the exact archives in disposable PostgreSQL 18 + temporary media storage. It must prove the original 62-row checksum lineage, exactly five forward migrations, 67-entry zero-apply replay, tenant/RLS/least-privilege ACLs, financial fingerprint parity, and actual media disk SHA256. If any step fails, the old cron remains untouched.
- Only **after** independent CP88 PASS, approved operator script confirms the crontab has not changed concurrently and switches precisely the single scheduled backup checkout root. The watchdog, schedule, env/log targets and all unrelated cron jobs remain byte-for-byte unchanged. It never restarts Billing, migrates live PostgreSQL, clears media, enables G10/G12 or changes WAL configuration.

### Operator invocation

From the reviewed **non-CI** clean release checkout, after its approved symlinks and normal dependency setup are verified:

```bash
node --env-file=.env.production scripts/a13-g20-backup-operator-cutover.mjs --check
A13_G20_OPERATOR_APPROVED=BACKUP_RESTORE_VERIFIED A13_G20_EXPECTED_SHA=<exact-reviewed-40-hex-SHA> node --env-file=.env.production scripts/a13-g20-backup-operator-cutover.mjs --apply
```

Do not run `--apply` in ChatGPT's CI-labelled QA checkout, unset CI/GITHUB_ACTIONS, move a production checkout by hand, or bypass backup evidence. If the approved operator checkout cannot be created/verified, **HOLD**.

### Verified code QA

- New operator cron/paired receipt/independent restore policy, CI rejection, and moving daily freshness window: **8/8 PASS**.
- Existing A13 diagnostics/backup/cron regressions: **19/19 PASS**.
- A00 combined native PG18 six-shard at previous implementation baseline: **934 total, 919 PASS, 0 FAIL, 15 SKIP**.
- A00 clean-source verified exact **62 → 67** local PG18 migration: checksum-tamper rejection with rollback, 5 applied/62 skipped, replay 0/67, FORCE RLS preserved.
- No fresh real production R2 archive/independent CP88 restore, no measured production RPO/RTO or PITR, no real physical COMMIT ACK-loss certification, and no app-image failback rehearsal have been performed by this QA session.

**Remaining privileged operator and release work:** Execute the above on a genuinely authorized non-CI machine, retain redacted authoritative CP88 evidence, independently test physical COMMIT socket-cut and newest-event readback, measure RPO/RTO, test safe app-only failback, approve Auth ACL migration and any 070/079 feature activation separately. Keep PR #30 DRAFT/HOLD until all production gates pass. Existing live app/data must continue uninterrupted.
