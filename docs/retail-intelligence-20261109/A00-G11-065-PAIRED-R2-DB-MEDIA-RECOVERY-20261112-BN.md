# A00 G11 065 — Exact Paired Encrypted R2 DB + Private Media Recovery (2026-11-12)

**Result:** Real production backup, both PostgreSQL and private-media encrypted bytes, successfully re-downloaded, authenticated, restored and cross-reconciled against the **same backup snapshot**. **Coupon production activation remains HOLD.**

## Exact executed recovery evidence

Original tested source: `ad609615a2682c4f71356c93d8ea4452901aedc1`.

- `G11_065_EXACT_R2_DB_AND_MEDIA_PAIRED_RECOVERY_PASS`; explicit `G11_COUPON065_PAIRED_BACKUP_QA=YES` and exact source SHA.
- Encrypted DB archive SHA-256: `c62601c7ee2dea57cd9dea2c0824809c118de5c33d8ef3dbf716bc3970be4dab`.
- Encrypted private-media archive SHA-256: `4bfbb3a75bf2b1fc572f6e925b88adbb99af31fc8a97eca5cf1bbb588529df2d`.
- Actual private media **1 object / 44,198 restored bytes**. SHA-256 of independently restored bytes matched the encrypted archive manifest. The complete manifest's object key, content SHA and byte lengths matched the **independently restored production database's** `product_media` reference count and aggregate SHA-256, not the live database at test time.
- Candidate `sql/065_g11_coupon_financial_ledger.sql` applied only to disposable restored PostgreSQL 18; canonical **60 migrations**, Auth/Consent/Dealer ACL, 3 coupon FORCE RLS tables and both deferred financial guards verified.
- **20 financial fingerprint groups preserved**, zero live migration, same live Docker image before/after, healthy app before/after, no coupon tables in production and no coupon posting.
- Temporary local decrypted media files, encrypted download and disposable Docker containers were deleted in `finally`. Two new **encrypted private R2 backup objects** were intentionally created, retained as disaster-recovery artifacts. No production product-image bytes or financial rows modified.
- Real run took `48.7 s`. No API credentials, patient/customer names, private object file keys, encryption key or complete backup contents logged in this handoff.

## New repeatable source-only recovery contract

- `scripts/backup-media-offsite.mjs`: returns private R2 media object identity, timestamp and encrypted SHA once GET/decrypt/actual file restore and live-media matching pass. The archive is never public.
- `scripts/backup-offsite.mjs`: retains existing `OFFSITE BACKUP PASS` marker format so old watchdog parsing remains valid, and prints an **additional** structured `G11_PAIRED_R2_BACKUP_V2` receipt binding encrypted DB and media object IDs, SHA-256, bounded creation timestamps and independently checked byte counts. Supports an absolute `BILLING_ENV_FILE` for isolated QA only, while default scheduled behavior stays unchanged.
- `scripts/g11-coupon065-media-r2-restore-readonly.mjs`: R2 GET only, AES-256-GCM auth, strict archive layout/duplicate/size/offset checks, actual independent disk byte restore, restored-DB metadata digest match and a maximum 20-minute source-pair window.
- `scripts/g11-coupon065-r2-prod-copy-preflight.mjs`: optional V2 receipt in `G11_COUPON065_PAIRED_RECEIPT_B64`, validates encrypted DB object digest, restores production DB, verifies candidate 065 only there, then decrypts and checks the **specified** media R2 archive against restored DB. A legacy marker alone does not assert media recovery.
- `scripts/g11-coupon065-new-paired-r2-rehearsal.mjs`: strict exact-SHA, healthy-live, 60-ledger and no-065-in-production preflights; explicit opt-in to create a **new** encrypted R2 DB and media backup. Runs independent paired recovery, confirms unchanged running image/ledger, removes all local temporary archives. This is a one-time operations rehearsal, not auto-activation or a production deployment.
- `tests/g11-coupon065-private-media-r2-restore.test.mjs`: decrypt/real byte roundtrip, bad encrypted hash, stale DB snapshot, wrong object count, bad key, duplicate object, trailing bytes, wrong R2 path/day and unpaired timestamps. **4/4 PASS**.

## Ongoing release blockers

1. A **frozen production migration namespace and source/image identity** for introducing 065 as the 61st canonical migration. Its source-only candidate remains unregistered, and the live DB remains on 60.
2. Dedicated least-privileged coupon LOGIN/secret provisioning and exact identity review; no real coupon writer credential has been created.
3. Signed production release/rollback window and final Merchant UAT on actual POS58/POS80 printers, scanner and authorized invoice/return flows; local Chromium/PG QA alone does not substitute.
4. Customer coupon redemption, owner management and campaign sends remain OFF until migration + credential + merchant release signoff. Existing ordinary Billing cannot depend on coupons.
5. Production daily cron currently executes the **running release checkout**, not this isolated QA branch. Its existing encrypted DB+media backup still works, but V2 pair-receipt enhancement is source only until a separately approved runtime/cron update.

**Verdict:** Exact DB+private-media byte-level recovery blocker **PASS for this test SHA**, but production migration/activation **NO-GO** until remaining gates pass. Future schema or media changes require a fresh paired recovery on the actual release SHA.
