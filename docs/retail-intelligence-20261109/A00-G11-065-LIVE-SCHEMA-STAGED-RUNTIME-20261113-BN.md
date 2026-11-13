# G11 Coupon 065 — Production Schema Applied / Runtime Staged (2026-11-13)

## Verified actual production actions

- Owner approved production Coupon rollout work. Before DDL, a fresh AES-GCM PostgreSQL + private-media backup pair was independently recovered from private R2. Financial fingerprint groups matched; Coupon 065 passed on disposable restored PostgreSQL 18, not live, before applying it.
- Production **migration 065 applied** once in the existing `ozzyl-billing-postgres-1` with the same `pg_advisory_xact_lock(2026,1106)` and a single transaction, after verifying **all 60 historical migration filename/SHA-256 pairs**. The exact 065 bytes SHA-256 were `6eb09bfc6e04c4f671093dc115ab3ba78341c6f59f471288eb51d6b1a65048e6`.
- Independent read-only live audit after migration: **61 recorded canonical migrations**, `G11_065_EXACT_LEDGER_INSTALLED`, all checksums matched, **3 FORCE RLS Coupon tables**, **2 enabled deferred finance guards**, restricted `ozzyl_coupon_writer` **NOLOGIN**. Generic `ozzyl_app` is not a Coupon writer.
- Minimal runtime release source: `2dc80f8032ec42bec2e6417f6e1a6dc458ac1890` (`release/g11-065-minimal-coupon-20261113`), built Docker image `sha256:9fb73aa55d3749a2d5b05db73c4f94df3836fe676e277c187f31c1fd7de793fc`, deployed as `ozzyl-billing:public` to **app service only**. PostgreSQL, tunnel and data/media storage were not recreated.
- Configuration: pre-release Compose comparison verified **17/17 unchanged existing runtime environment values**, including Auth Session, Auth Control, Consent and Cash Refund writer URLs, no DB-owner credential in HTTP. The sealed config combines `.env.production` and `.env.auth064` (both mode 0600), existing retail-media and cash-refund overlays, and a **nonsecret G11 schema-only** Compose overlay.
- Deployed runtime `G11_COUPON_LEDGER_PRESENT=true`, `G11_COUPON_MANAGEMENT_ENABLED=false`, `G11_COUPON_POSTING_ENABLED=false`, `G11_COUPON_CHECKOUT_DATABASE_URL` empty. **Coupon redemption NOT active.** No Coupon live invoice, refund or void executed.
- After deployment: local `/api/ready` returned `{"ok":true}`, app and PostgreSQL health checks passed; Cloudflare tunnel running. Public `https://billing.ozzyl.com/api/ready` from VPS automated curl returned Cloudflare `cf-mitigated: challenge` HTTP 403; **not evidence that a human public browser UAT passed or failed**.
- Separate post-migration/post-deploy encrypted R2 backup: `ozzyl-billing-2026-11-13T10-10-00.118Z-c71a79d6.pgc.gcm`, encrypted checksum `d94617a19ff93b8cb60ac67f1d0400c75decba7b5cf3c6735268dca24d6fb90f`. Private-media encrypted checksum `58a4682ed57596a287da049a4b6b545c5b77d061639f3bcc0a7ccc3426f39d54`. **R2 download checksum, PostgreSQL restore and media restore PASS**, 1 media object/reference. No secrets or customer records in this report.
- Rollback runtime image remains tagged `ozzyl-billing:pre-g11-8da2013d` (image `sha256:b2c4ee315bb8fe8bb07bd5842a5e91333d31906b86b8a882c2031c3afff394c1`). **065 schema and its ledger are forward-only: never drop or falsify the migration on rollback.**
- Post-deploy legacy read-only finance check detected **zero** cash/supplier anomaly counts but labelled its result `READONLY_FINANCE_SCHEMA_MISMATCH` because the script still hardcodes **60** rather than installed **61**. That audit checker must be updated and re-run; do not report its overall PASS.

## Activation blockers / required follow-up

1. A protected new `ozzyl_coupon_checkout` LOGIN must be provisioned through an **authorized secret manager / approved operational mechanism**. Required: unique credential, exact two inherited non-SET/non-ADMIN memberships (`ozzyl_app`, `ozzyl_coupon_writer`), 3-connection limit, network/ACL validation, no owner DB credential in the HTTP app. An attempted ad-hoc secret-provisioning script **was blocked by workspace safety controls**; no dedicated login was created, and **no workaround was used**.
2. Preserve G11 schema-only Compose override and both existing restricted Auth/Consent secret sources in every further deployment. Do not recreate using `.env.production` alone.
3. Real merchant UAT on POS58/POS80, scanner, receipt/cutter and appropriate Android device, plus financial signoff, remains unverified. Automated browser/PG18 tests cannot attest hardware.
4. Only after credential/permission validation and physical-finance acceptance should separately authorized management and posting flags become true. `G11_COUPON_LEDGER_PRESENT=true` must be retained indefinitely once redemptions begin.
5. Final public browser UAT should differentiate Cloudflare challenge from application errors.

**Production disposition: SCHEMA INSTALLED + MINIMAL RUNTIME STAGED, COUPON POSTING OFF.**

This document records already-executed checks and must not be treated as an authorization to bypass remaining gates.
