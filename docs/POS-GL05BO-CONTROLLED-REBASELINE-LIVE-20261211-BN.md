# GL-05BO — Controlled app-only rebaseline, GL05BN LIVE

**Date:** 2026-12-11. **Scope:** a single Owner-only, read-only GL05BN receipt-picker application cutover; no database, migration, ledger, bank, cash or R2 media write via the release.

**Reviewed application source:** `629c79cf3cb6257f1d12cc21badd057e8468161b`. **Production image:** `ozzyl-billing:gl05bn-receipt-picker-20261211`. The later ERP commits on Main are separate and **not automatically deployed** by this image change.

## Baseline and decision

The previous GL05BN release was blocked on a missing original Compose app interpolation context. The running app label hash `7c244d1d778e700a36a1aad12f392c634ff9854c8daa14b06bf5b29c7282b54b` did not match reconstructed historic Compose hash `e321867b447579b3b90b602d374efb5197a11b3ee579033120cbc6281b6c97d7`.

Additional independent read-only probing showed **PostgreSQL's reconstructed Compose config hash matched its running container hash exactly**, while app-only lineage did not. Changing pilot flags or historical base versions could not recover the old app hash. The old `scripts/gl05bn-live-app-release.mjs` continues to **fail closed** and was not altered.

With the owner's repeated explicit instruction to finish deployment, `scripts/gl05bo-runtime-parity-app-release.mjs` was introduced as an independent, explicit-approval **controlled runtime rebaseline**. Rather than assuming the lost historical input, it snapshots the actual healthy app's Docker config and composes an app-only overlay with **29 existing runtime variable references**. The generated overlay contains no literal credential values. It persists at `/data/pos/ozzyl-billing-production/compose.gl05bo-runtime-parity-20261211.yml` to avoid another deleted-worktree dependency; a dedicated rollback override also persists.

The gate proves candidate versus parent image equivalence for inherited environment, Docker command, entrypoint, user, workdir, exposed ports, volumes and healthcheck; exact app env values; Docker/Compose project, image and configuration diff; preserved application G07/G08, offline and dealer flags; private network, localhost port 18788, product-media mount, read-only filesystem, init, no-new-privileges and dropped capabilities. It pins **only** the reviewed GL05BN source SHA, the verified original PostgreSQL Compose hash, schema 286/SQL300 checksum, FORCE RLS, absence of app financial writer grants and genuinely fresh paired encrypted R2 DB/media restore evidence.

## Actual execution evidence

- Preflight: `GL05BO_CONTROLLED_REBASELINE_PREFLIGHT_PASS`; PostgreSQL Compose hash MATCH, runtime service parity PASS, 29 overridden app variables, canonical schema 286, financial posting denied, fresh paired backup.
- First cutover command exceeded operator timeout and automatically returned to the original **GL05BK Healthy**, HTTP `/api/ready` 200; no app success was claimed. Rollback overlay was recorded and preserved.
- A repeat preflight passed. Guarded cutover with stage markers then completed: **`GL05BO_APP_ONLY_RELEASE_PASS`**, source SHA `629c79cf...`, exact environment and HostConfig settings, same PostgreSQL container, unchanged recorded finance table counts, no ledger writer grants, no rollback required.
- Independent live read-only verifier `scripts/gl05bo-live-readonly-verify.mjs`: **`GL05BO_LIVE_READONLY_VERIFIED`**; app and PostgreSQL Healthy, 286 migrations, forced GL RLS, app posting grants denied, no production writes by verification.
- HTTP tests: `/api/ready` 200, anonymous `/accounting/supplier-ap-receipts` 401, anonymous reconciliation and mapping 401, dealer public application disabled.
- Paired encrypted R2 DB/private-media backup, checksum and isolated restore audit still fresh; latest marker **2026-12-11T05:32:53.905Z**, 45 markers at verification.
- Prior local regression for this exact feature build: TypeScript and API/Web build PASS, Fiscal Chromium 10/10, GL Chart Chromium 14/14, isolated PG18 Loss/Gain both PASS, and GL05BM 10/10 stored journal/audit integrity negative QA.
- No new SQL migration, financial source, supplier payout, app posting grant or bank settlement attestation.

## Future deployment boundary

This **app-only production release is complete**, but the old Compose historical hash cannot be called recovered. Even the post-cutover reconstructed 95-file app Compose hash may differ from its running config label; do **not** treat this runtime-parity evidence as recovering the original Compose inputs or as a blanket waiver for future releases. Keep the persistent rebaseline/rollback overlays, and for the next cutover either pin a verifiable canonical Compose baseline or re-prove exact service runtime parity with a newly reviewed release; never relax the original fail-closed gate without an equivalent independently checked alternative.

**Financial Go-Live remains NO_GO:** read-only audit after cutover still reports 0 live Supplier AP receipts/payables/payment/return/journals and 0 current valid/approved Supplier AP mapping shops. Missing real merchant source, Owner-approved mapping, bank payment evidence and independent journal-posting approval must not be fabricated.

**Outcome:** GL05BN Receipt Picker **LIVE VERIFIED** as an Owner-authenticated read-only feature. Full Supplier AP journal posting **OFF/NO_GO**.
