# GL-05BX — Independently verified Production LIVE release (2026-12-12)

**Parent:** `ozzyl-billing:gl05bu-ap-source-integrity-20261212`, exact deployed source `c7deb8b96c36ce54b24b1c83d42e650e56ea93a7`. **Candidate source:** `cbd761f91223f2b7d4dd35e26e80f8bb39305c2e` on `task/gl05bx-ap-full-cohort-live-20261212`. The already-merged Main functional change is GL05BW commit `8aa054b4f222aa3fcff65b3155882d26a8a9ce60`. Deployment was source-pinned to live GL05BU and did not deploy other newer Main features.

## Recorded gated release

- Exact Docker image `ozzyl-billing:gl05bx-ap-full-cohort-20261212` built from pinned GL05BU and new Web/API artifacts; source revision label `cbd761f9`, `org.ozzyl.gl05bx.aggregate-census=true`, `org.ozzyl.gl05bx.financial-posting=false`.
- Executed `node scripts/gl05bx-runtime-parity-app-release.mjs preflight`. Actual result `GL05BX_CONTROLLED_REBASELINE_PREFLIGHT_PASS`, PostgreSQL Compose hash verified, 29 runtime env overrides safely preserved, source/app runtime parity true and schema 299, paired encrypted R2 DB+private media backup and isolated restore marker recorded `2026-12-12T03:25:01.899Z`.
- Historical app Compose hash remains unreconstructable (`oldAppComposeHashMatch:false`) and was **not** treated as proof. Controlled runtime parity gate verified current app HostConfig/security/env/volume/network settings and image-only overlay. This limitation persists for later deployments; do not reuse the fixed-parent script on a different running image.
- Executed `GL05BX_APPROVED_APP_REBASELINE=YES node scripts/gl05bx-runtime-parity-app-release.mjs app`. Actual response `GL05BX_APP_ONLY_RELEASE_PASS`: new image Healthy; same PostgreSQL container; env, HostConfig and private media mounts preserved; financial table row counts before and after identical; generic journal posting OFF; rollback not required.
- Independently read back new Docker image as **Healthy**, source SHA `cbd761f91223f2b7d4dd35e26e80f8bb39305c2e`. PostgreSQL Healthy; `/api/ready` HTTP **200**, new Owner source integrity and existing mapping anonymous requests HTTP **401**.
- Live Web asset `G16BranchWorkspace-B3Oq91Nn.js` includes the 10,000-row UI. Live API bundle includes `LIMIT 10001` bounded SQL.
- Production schema migrations **299**, purchase receipts **0**, supplier payables **0**, recorded supplier payments **0**, journals **0**. `ozzyl_app` journal INSERT privilege **false**.
- Independent GL05AW live read-only gate re-run from current Main: all **299/299** canonical migration SHA-256 matches; audit status **NO_GO**, expected exit **2**, no schema drift false positive, no production writes.
- Pinned source pre-release QA: combined old/new unit **13/13 PASS**, 390px Fiscal Chromium **12/12 PASS**, TypeScript and Web/API production build PASS. Separately, the new aggregate SQL was executed against actual Production PostgreSQL in a `REPEATABLE READ READ ONLY` transaction with shop-scoped filter; returned `NO_RECORDED_AP_SOURCE`, `scanComplete:true` and `canPostJournal:false` without writes.

## Business status

GL05BW/GL05BX bounded Source Integrity implementation, tests, Main merge and read-only Production deployment are **complete**. This **does not** mean full Supplier AP Financial Posting GO. There is no real merchant source in Production, no accountant-approved current AP Liability mapping, no source-locked verified journal trail and no independently verified cash/bank payout. Receipt–Payable link consistency (even for complete 10,000-row cohorts) cannot certify any of them. Financial Posting remains **NO_GO** and generic app journal grants remain disabled.

Future work requires real signed/authorized merchant purchase sources and independently documented accounting/bank approvals; do not seed artificial Production business transactions or silently activate posting.
