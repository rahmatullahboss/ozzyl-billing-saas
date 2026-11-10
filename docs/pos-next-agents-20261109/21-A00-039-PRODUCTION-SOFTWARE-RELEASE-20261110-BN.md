# A00 — Ozzyl Billing Production Software Release 032–039 · 10 November 2026

**Status: SOFTWARE DEPLOYED; PHYSICAL HARDWARE OWNER UAT OPEN.**

## Exact versions and scope

- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Exact application-runtime source independently certified: `793b38b99362e08629e9afe7e7357e5c5c49d308` (included in later review commits).
- Built application image from exact runtime/source checkout `32892053065347872641549ddc9a68df629022c8` (post-runtime changes were QA/recovery/cron/security-provisioning scripts only).
- Image: `ozzyl-billing:039-3289205` / public tag, digest `sha256:d2b77f636bdfee168b88ccf51454a766b37a43d249c9321f4be5fae9f4435382`.
- GitHub main before release: `ab8df8bcef2692f4a9b188c126c77ea268686410`, fast-forwarded to `3289205...`, then `52a31637ff9aed4b4974c60ca84c8d6ada86f81d`, then `b561e69d564882a9cbc6ba2c9977357813edade9` prior to this report.
- Deployed source checkout: `/data/pos/ozzyl-billing-release-039-20261110`. Original running checkout `/data/pos/ozzyl-billing-live-20261106` and its preexisting uncommitted sibling changes were not reset or modified.
- Previous image preserved without deleting layers: `ozzyl-billing:rollback-pre039-20261110` => `sha256:a71c8cef23dede313d33905c6c07dfab139145b78e072aec125bad8fbbd56db8`.
- The owner explicitly retains responsibility for physical printer, scanner, label printer and cash-drawer **hardware** integration/UAT. No physical device PASS was inferred.

## Software QA before release

- Full exact-product SHA: **73 native files, 300 tests: 295 PASS, 0 FAIL, 5 optional SKIP**, 44 browser specs: **81/81 PASS**.
- Additional opt-in suites: R06 3/3; R02 5/5; R09 11/11; R10 Chrome 3/3; weighted stock 14/14 and one browser.
- G03 PostgreSQL 18 privilege test, Agent02 adversarial QA and stronger Agent04 BigInt refund ledger validation PASS.
- Real 2026-11-10 encrypted private R2 PostgreSQL restore to disconnected PG18 followed by 032–039 rehearsal; **27→35** ledger, all 8 migrations applied on copy, 40/40 preserved historical table fingerprints, 11/11 original financial FORCE RLS, owner/generic executor separation PASS. Recovery ACL/GRANT defect corrected; restored app privileges and post-039 backup/restore roundtrip PASS.
- Disk preflight before release: 391.46 GiB free, 27.63% of /data (minimum 20 GiB and 5%). Docker Compose standard/private-media/cash-executor overlay config PASS.
- Local host ops/cron safety 18/18 PASS. New backup cron alignment script 9/9 negative tests PASS; executor software-owner delegation guard 5/5 PASS.

## Production actions completed and evidence

1. GitHub `main` advanced via **non-force fast-forward**; no GitHub Actions or auto-deploy hook. Production app explicitly deployed from clean release checkout.
2. Canonical backup cron changed **only Billing daily runner** to release checkout (daily 03:25 UTC); watchdog and unrelated HMS/other cron lines preserved, original log path unchanged. Fresh encrypted R2 backup after this change: 2026-11-10T06:38:26.657Z; PostgreSQL + private-media restore PASS.
3. Before DB mutation obtained another fresh backup **2026-11-10T07:19:18.692Z**; R2 download checksum, restored PG18 and media restore PASS, 1 private media object, 1 active DB metadata reference.
4. Retagged new independently built image under `ozzyl-billing:public`. Old running app unchanged until schema migration completed.
5. Production PostgreSQL migration: `MIGRATION_PASS` **8 applied, 27 skipped, 35 entries**, atomic advisory-locked SHA256 history, from 032 to 039 inclusive. Second production migration run: **0 applied / 35 skipped**, no additional schema modifications.
6. Generated a **distinct, strong 64-character base64url payout password**, only in the canonical host private `.env.production` (regular file permission 0600). No credential/real customer data written to GitHub or logs. This statement records configuration type/length, **not the secret**. Dedicated production `ozzyl_cash_refund_login` created only after 038 SHA verified. Post-provision check `LOGIN_READY`; generic app is **not** executor member.
7. Updated **only** `ozzyl-billing-app-1` with same private media mount + restricted cash executor Compose overlay: `docker compose ... up -d --no-deps app`. PostgreSQL and Cloudflare tunnel were not restarted. New running app image `sha256:d2b77f...`, Docker health `healthy`.
8. Verified app's cash executor environment targets the same PostgreSQL `postgres:5432/ozzyl_billing`, but has separate username and password from `ozzyl_app`/owner.
9. **Real production DB role read-only queries:** `ozzyl_app`: `executor=false`, `payout=false`; `ozzyl_cash_refund_login`: `executor=true`, `payout=true`. The `039` supplier-four table FORCE RLS: **4/4**; final migration ledger **35/35**.
10. Post-deploy local health: `http://127.0.0.1:18788/api/ready` returns `{"ok":true}`; homepage HTTP **200**; public-config signup available; unauthenticated real GET to Cash Refund status and Supplier Purchases APIs both HTTP **401**. App healthy, PostgreSQL healthy, tunnel running, no service restart other than app.
11. Post-deploy encrypted R2 database + private-media backup and isolated restore PASS, both directly (07:24 UTC) and persisted in protected canonical scheduled log at **2026-11-10T07:27:15.736Z**: `FRESH_DB_MEDIA_RESTORE_MARKER` with 1 private media object + 1 active metadata reference. Latest backup log remains shared with unchanged watchdog.
12. Public `https://billing.ozzyl.com/` and `/api/ready` from this **datacenter-origin curl** returned HTTP 403 with `cf-mitigated: challenge` and `server: cloudflare`. Local origin homepage/ready PASS; this is a Cloudflare Managed Challenge, **not proof of a broken origin**. No Cloudflare security configuration was weakened. Human browser public sign-in still needs a separate check.

## Outstanding conditions and responsibility split

**Production software is deployed.** These cannot be called PASS without actual evidence:
- **User-owner physical UAT:** POS58/POS80 thermal, cutter/Bengali, A4/A5 print, 38mm Code128/QR labels, scanner HID/duplicate behavior, real drawer opening/closing and observed physical CASH payout. Follow [Issue #11](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/11) and the 14-case signed checklist. Do not use actual customer refunds or live money as an unsupervised smoke.
- **Public browser access check:** human challenge-completing access from usual customer/mobile connection, including Owner login and protected financial UI (not covered by a datacenter-origin curl).
- **First real Owner physical payout:** not executed by A00 on a live customer/source. Credential/role security and isolated Fastify/PG18 regression verified, but real shop cash reconciliation stays owner-operated.

## Rollback and recovery

- Prior immutable **image** remains tagged `ozzyl-billing:rollback-pre039-20261110`. An application-level rollback may use that image after Coordinator review; do **not** roll back already-applied production financial schema by deleting 032–039 tables/ledger or altering immutable payout history.
- Fresh pre- and post-deploy encrypted R2 full DB + private media archives exist with verified restores; retain them securely. Restoration of the entire database is a disaster recovery operation requiring explicit incident assessment; never perform a silent live restore.
- On app unhealthy/cash ledger error, freeze affected financial posting route/traffic, inspect immutable audit and role status, and choose safe forward fix or app-only rollback. Do not release an unaudited finance hotfix.
- Log expected Cloudflare datacenter challenges separately from origin 5xx; never relax WAF rules based only on 403 from automated curl.

**Verdict: SOFTWARE RELEASE DEPLOYED; live migration/role/health/backup verified; hardware UAT + human public-browser check remain independently unverified.**
