# Ozzyl Billing — Owner Printer & Scanner Self-Test Production Release
Date: **2026-11-09 (Asia/Dhaka)**. **Technical release PASS; physical device acceptance NOT RUN.**

## Exact release
- Private GitHub `main` application source `2768de44bdf88e296dd3029b5ee5dffb80058518`.
- Release Docker tag `ozzyl-billing:release-2768de4-20261109`.
- Running Docker image ID `sha256:d24694c6a294884a07b6f299de9c6ff5295bead064edd60fe558f4fe965ad87e`, confirmed equal to expected release image.
- Previous live image saved as `ozzyl-billing:rollback-before-2768de4-20261109` before changing public release tag. No new SQL schema migration, though reversing app images requires checking compatibility if financial writes occurred.
- Application container recreated only; PostgreSQL and Cloudflare tunnel NOT recreated.

## What is live
- Owner **দোকান ও বিল ডিজাইন** page now contains **প্রিন্টার ও বারকোড স্ক্যানার পরীক্ষা** at the bottom, lazy-loaded. Cashier's ordinary billing interface is unchanged.
- Local scanner field accepts input followed by Enter, clears raw code, shows only length/count in this browser tab. Manual typing can produce the same result. No device model confirmation, remote storage, billing, or audit write.
- A separate synthetic, static print-sample popup for selected POS58, POS80, A5, A4 or Letter paper. Hardcoded Bengali/English sample clearly says NOT A SALE and includes no customer, shop or real invoice fields. User presses a button in the popup to open browser print dialog. Popup blocked is explained in Bengali.
- Does **not** mark actual thermal printing, cutter, Bluetooth pairing, paper feeding, driver, barcode scanner hardware or merchant staff acceptance as PASS.

## Local source QA (before source merge and release)
- `npm run build` PASS: TypeScript, Vite frontend and API; self-test lazy JS ~6.90 kB and lazy CSS ~1.02 kB; first checkout JS ~504.62 kB unchanged.
- `npx tsx scripts/verify-retail-qa.ts`: **163 PASS, 0 FAIL, 4 environment-gated SKIP**; disposable native PostgreSQL and synthetic snapshot recovery PASS (28 tables, 22 forced-RLS).
- `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts`: PASS local PostgreSQL permissions/10 RLS preflight, POS stock 7 PASS, operations 18 PASS, TypeScript and build.
- New Playwright spec `hardware-self-test.spec.ts` PASS: Owner setup, Enter scan length/counter/clear, synthetic popup for POS80, POS58 and A5, text and size CSS, zero invoice POST. Initial test failures were locator-only mistakes corrected and retested.
- Entire 33-file Playwright test discovery suite: **17/17 isolated batches PASS; 33/33 browser spec files PASS** on synthetic Fastify / disposable PostgreSQL. No hosted CI/GitHub Actions.
- New source task branch `feat/pos-hardware-self-test-20261109`, commit `2768de4` non-force fast-forward to GitHub `main` from `8ae48c7`. Existing visual screenshot/PDF artifacts and node_modules symlink were left unstaged.

## Production release safeguards and evidence
1. Read-only storage preflight PASS: /data 484.01 GiB free (34.17% available), above 20 GiB / 5% thresholds.
2. Prior app+PostgreSQL HEALTHY, Cloudflare tunnel running; read-only SQL showed 24 migration ledger entries / 24 forced-RLS tables.
3. Fresh predeploy encrypted R2 DB+media backup `ozzyl-billing-2026-11-08T23-43-35.382Z-c7d79590.pgc.gcm`: R2 checksum verified, PostgreSQL and media restore PASS, 0 actual media objects / 0 references.
4. Exact `2768de4` source independently verified a restored copy, twice checked migration, 17 financial baselines, 7/7 integrity zero, least-privilege app DB role, two-tenant RLS, 11 original invoices retained; `productionDatabaseMutated=false`. SHA256 of archive `1104b863e0475eca0d52fbecf4651acb1f85eeba472b2361105295748e7a0598`.
5. Clean release Docker image successfully built from qualified source with `Dockerfile.pilot`; old image saved in rollback tag.
6. Guarded production migrator returned `MIGRATION_PASS applied=0 skipped=24 ledgerEntries=24 targetSchemaModified=false`.
7. `docker compose --env-file .env.production -f compose.yml up -d --no-deps --no-build --force-recreate app` PASS; database/tunnel untouched.
8. Runtime SHA256 matches exact expected release image; `GET /api/ready` 200 `{"ok":true}`, anonymous `/api/me` and owner receipt settings both 401. Live migration ledger 24 / forced-RLS 24.
9. HTTPS Chromium public smoke `node scripts/public-check.mjs` PASS: `billing.ozzyl.com` homepage/direct signup HTTP 200, signup CTA, mobile+desktop forms; no account, bill, email or payment created.
10. Postdeploy encrypted R2 archive `ozzyl-billing-2026-11-08T23-45-45.449Z-9823c8c3.pgc.gcm`: download checksum MATCH, PostgreSQL/media restore PASS; exact-source independent restored-copy preflight PASS: 17 retained financial metrics, 7/7 integrity zero, two-tenant RLS, least privilege, 11 invoices preserved, production DB untouched. SHA256 `eda35b5fd29fc21daf0c48f2bd80ef1930df8f5cdafb944a9526c2caf39ab10d`.

## Still unverified / limitations
- Authenticated **real merchant Owner/Cashier operator** smoke not run in live production.
- A keyboard test can imitate scanner input. Physical USB/BLE barcode reader and 58/80mm thermal printer output, Bangla glyphs on real paper, cutter, driver, pair/reconnect and paper feed still require owner/operator hardware UAT.
- Production backups contained zero actual media objects. A separate synthetic nonempty R2 file roundtrip passed earlier; **actual production media bytes + metadata restore has not been certified**.
- Full production cashier search p95, advanced DB PITR and physical devices remain outside this source release. Avoid interpreting simulator/browser tests as device acceptance.
