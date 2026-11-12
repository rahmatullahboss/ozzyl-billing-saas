# A00 G11 Coupon 065 — R2 production-copy recovery rehearsal (2026-11-12)

**Result:** Candidate schema PASS on a real encrypted R2 production backup restored to **disposable PostgreSQL 18**. **Production release = HOLD.** No live migrations, coupon claims, customer messages, payouts, role creation, or application restart performed by this rehearsal.

## Tested source / scope

- Tested task source: `b8b3aeabb944da639c6be622536854da6ad04c8f` (final main-reconciled SHA must be rechecked).
- Actual source of backup: existing independently logged encrypted R2 PostgreSQL backup paired with private-media marker, dated **2026-11-12**. Encrypted archive SHA-256: `6e3722863e154723550f13639e7c26e066579e8d495755765d0e021abf0121f8`.
- Production backup historical schema contains **60 recorded migrations**; candidate `sql/065_g11_coupon_financial_ledger.sql` is **NOT** in the canonical migration manifest, is never run against the live database, and does not alter existing migration checksums.
- New additive, explicit-opt-in `scripts/g11-coupon065-r2-prod-copy-preflight.mjs` downloads the latest verified encrypted archive from R2 (`get`, never `put/delete`), verifies size/age and AES-GCM authentication, runs the independent daily network-isolated `pilot-restore-check.mjs`, then invokes an upgraded restored-production-copy `verify-production-copy-auth064-preflight.mjs` in a random loopback-only PostgreSQL 18 Docker instance. Temporary archives/containers are removed. All sensitive data and error output are redacted.
- `verify-production-copy-auth064-preflight.mjs` now recreates the missing 056–064 ACL-only **NOLOGIN** role placeholders in its disposable restore, matching the existing pilot checker. Its candidate `065` step executes only with `G11_COUPON065_PRODCOPY_QA=YES` and matching `G11_COUPON065_EXPECTED_SHA`. Ordinary preflight stays unchanged if opt-in absent.
- `scripts/pilot-restore-check.mjs` now includes inert `ozzyl_coupon_writer` NOLOGIN placeholder so encrypted backups **after a future authorized 065 release** can restore restricted coupon ACLs. This does **not** create a role in production.

## Exact real-backup rehearsal results

`G11_COUPON065_R2_RESTORED_PRODCOPY_PASS` from SHA `b8b3aeabb944da639c6be622536854da6ad04c8f`:

- Decrypted and restored the actual production archive in two separate isolated PG18 checks: **PASS**.
- Original production-copy invoice count **12** (aggregate only); **20 financial fingerprint groups** preserved across baseline 60 migrations and unregistered candidate 065.
- Three Coupon tables FORCE RLS, `ozzyl_coupon_writer` NOLOGIN with no elevated roles, generic `ozzyl_app` cannot insert offers/redemptions/reversals or read unreleased offers. Read-only redemption receipt lookup permitted.
- Two DEFERRABLE finance guards exist: closed invoices cannot be committed without coupon reversal; tracked partial returns must have exactly proportional evidence.
- Existing Auth, Consent, Dealer, cash-refund and POS app least-privilege checks on restored data: PASS. Canonical migration ledger remains **60** on the restored copy; **no** live migrations applied.
- Paired media marker was verified, **but this rehearsal did NOT download and independently restore the private-media bytes**. Do not confuse marker presence with a new current-source paired recovery certificate.
- Existing separate synthetic HTTP/PG18 QA already exercised one-use concurrency, invoice+coupon atomic rollback/commit, Owner/Cashier authorization, manual discount exclusions, full refund, void, partial return `333+667` poisha, zero-poisha rounding, idempotent replay, fail-closed feature flags and ordinary no-coupon Billing/Refund flows.

## Production release order — BLOCKED until approval

1. Freeze an exact release SHA and all concurrent agent contributions; independently audit `065` namespace ownership, current 60 migrations and no historical checksum drift.
2. Obtain a new full encrypted R2 PostgreSQL **and private-media bytes** backup, independently restore both and reconcile live media references to bytes. Prepare a signed rollback window and image digest.
3. Dry-run the exact frozen image, ordinary Billing/Refund/Tax/Stock, 2-shop RLS, scanner/printer physical flow and a full authorized merchant end-to-end coupon sale on a safe test shop.
4. **Never** turn Coupon posting/management ON before 065 is applied. After the backup/restore and release gate, run forward-only 065 migration once and check three FORCE RLS tables, NOLOGIN group, triggers, historical data fingerprints and 61-ledger history. No destructive rollback of coupon evidence.
5. Provision a uniquely scoped **dedicated LOGIN** inheriting only `ozzyl_app` + `ozzyl_coupon_writer`, with `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`, unique secure secret and restricted host access. Do not reuse Auth/Consent/Dealer/Cash Refund credentials. Keep `G11_COUPON_MANAGEMENT_ENABLED=false` and `G11_COUPON_POSTING_ENABLED=false` until test authorization and cash/refund/void/partial-return parity.
6. Once schema exists across all instances, `G11_COUPON_LEDGER_PRESENT=true` MUST stay true indefinitely for any existing coupon redemption. If activation fails, disable **only** new posting/management; preserve ledger readback and compensation. Do not delete redeemed evidence or reset migration 065.
7. Merchant UAT: real Owner Draft→Activate→Close, Cashier quote, fixed/percent coupon, exact checkout amount, thermal/A4 receipt, full refund, void, concurrent redemption, late partial return, tax-ON incompatibility, and Android-capacitor UI. Verify old ordinary POS sales continue.
8. Verify fresh daily backup restore with 065 role placeholders, backup cron/watchdog, merchant cash/printer evidence and sign-off before leaving HOLD.

**Remaining independent release blockers:** exact new-source paired DB+media recovery certificate, production 065 migration authorization, dedicated least-privilege login issuance, physical printer/scanner/merchant UAT, signed rollback window and final coupon activation approval. None is completed or implicitly authorized by this test.

**User-visible status:** Source-only Coupon UI may be present in live compiled assets but management/posting remain OFF and hidden. General POS Billing continues; optional coupon feature must never block an ordinary invoice.
