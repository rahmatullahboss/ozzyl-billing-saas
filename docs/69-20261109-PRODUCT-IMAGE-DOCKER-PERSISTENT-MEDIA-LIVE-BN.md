# Ozzyl Billing — Product-photo WebP and persistent Docker media production activation

**Date:** 2026-11-09 (Asia/Dhaka).
**App source/main SHA:** `46eecec47a380d23839e2503b09bba1f728b5f92`.
**Production endpoint:** `billing.ozzyl.com`.
**Delivery:** owner-authorized, after independent encrypted DB+media recovery gate.
**Important:** code, container and media volume are live; an authenticated real-merchant photo upload and nonempty active DB-metadata-to-file restore have not yet been observed.

## Bug and correction

- The product photo modal depended on lazily loaded barcode modal CSS. The photo dialog now has eager modal CSS, portals to `document.body` and a mobile-constrained layout.
- All new JPEG/PNG/WebP product photos are decoded and **compressed in the browser** to a new WebP (max 1024px edge, target <=512 KiB) before upload. Original bytes are never sent to the API; retry, progress, preview and errors remain visible.
- Server Sharp decodes/re-encodes uploaded media and adaptively reduces quality/edge to fit <=512 KiB, with magic-byte, MIME and pixel bounds enforced. Owner-only writes, shop tenancy, RLS, idempotency and SHA-256 remain.
- Photos are stored as private `*.webp` files on the **host** through the Compose overlay, not embedded in the Docker image, ephemeral container layer or PostgreSQL. Metadata remains in PostgreSQL.

## Verified QA on source

- Isolated PostgreSQL migrations/permissions, full Node suite: **139 PASS, 0 FAIL, 26 SKIP** (26 optional/disposable-only cases remain excluded from that general suite).
- Private media API/RLS upload/replace/delete/replay and disk-failure tests: **5 PASS, 0 FAIL, 0 SKIP** in a separate disposable DB.
- Full Playwright Chrome: **16/16 batches PASS**, covering 32 `*.spec.ts` files. All browser batches used fresh disposable databases that were deleted after each batch; product-photo spec uses a mocked photo upload endpoint.
- TypeScript, production build and local storage preflight PASS; **18/18 ops tests PASS**; production dependency audit: **0 vulnerabilities**.
- Existing shared local QA DB with 100 duplicate SKU groups and legacy baselined migration grants was not mutated. No migration 029 was delivered, avoiding conflict with `029_pharmacy_mode.sql` elsewhere.

## Production preflight and deployment evidence

- Production SQL read-only status: 24 migration-ledger rows, latest `028_catalog_sku_normalized_unique.sql`; `invoice_lines.reserved_pieces` grant true; duplicate SKUs 0; product-media FORCE RLS true; active media metadata 0. **No production database migration performed** for this release.
- `BILLING_MEDIA_HOST_DIR` pointed to `/data/pos/ozzyl-billing-private-media`; verified private non-symlink folder UID/GID 1000, mode `0700`, writable to the Node runtime. Disk capacity preflight HEALTHY (around 484.7 GiB free).
- Compose command `docker compose --env-file .env.production -f compose.yml -f compose.retail-media.yml config --quiet`: PASS.
- Immediately prior to Docker runtime change, encrypted private R2 combined DB+media backup independently downloaded and restored: `ozzyl-billing-2026-11-09T00-09-37.952Z-22026a1c.pgc.gcm`, DB SHA MATCH/RESTORE PASS; empty media archive RESTORE PASS.
- Built app image from exact `main` source: `sha256:abd6f290519ac7d9...`. Recreated `ozzyl-billing-app-1` with the **two Compose files**, `OZZYL_MEDIA_STORAGE=local`, `OZZYL_MEDIA_DIR=/app/product-media`; verified writable bind mount from host folder to `/app/product-media`.
- PostgreSQL and app both healthy, Cloudflare Tunnel running; `http://127.0.0.1:18788/api/ready` returned `{"ok":true}`, public config returned `signupAvailable:true`. Unauthenticated private image route returned expected **401**.
- Verified deployed minified bundle contains browser WebP processing and photo modal source.
- Wrote a **32px synthetic WebP** through Node in the live container under a random 256-bit-named private file; after restarting app container the same WebP bytes and SHA-256 were present. This proves persistence across container restart.
- With that 1 synthetic WebP file present, combined encrypted DB+media R2 backup: `ozzyl-billing-2026-11-09T00-12-19.266Z-5fac2e70.pgc.gcm`; independent download/checksum and isolated restore **PASS**, **media objects 1**, **active DB metadata references 0**. Confirmed synthetic file had no database reference; then removed **only the exact checksum-matched test object**.
- Cloudflare's public hostname returned **403 with `cf-mitigated: challenge`** to a datacenter HTTP client. It is a Cloudflare challenge, not evidence that the application failed. Do not weaken Cloudflare anti-bot rules for this check.

## VPS portability and remaining user acceptance

To migrate: transfer the tested source/image, securely stored deployment environment and tunnel credentials, an independently verified PostgreSQL backup **and** the complete private `BILLING_MEDIA_HOST_DIR` directory. Preserve `0700` directory and `0600` file permissions with UID/GID suitable for the destination Node runtime. Mount `compose.yml` + `compose.retail-media.yml`; reconcile DB product-media object keys/SHA-256 against restored WebP files and test an authorized image GET after restart. Merely copying Git or Docker image does **not** transfer images.

The next real merchant owner should upload a product photo using the now-active UI, verify preview and reload, and confirm the image persists through app restart. Then run a new encrypted R2 combined backup and independent restore with **activeMetadataReferences > 0** and checksum match to certify nonempty DB-metadata-to-media recovery. Do not falsely treat this synthetic file-only round-trip as that certification.

Existing media-backup implementation has a 128 MiB total archive bound; monitor backup size and plan streaming/chunked archiving before growth reaches that threshold. Keep the daily encrypted DB+media backup and independent verification enabled. Avoid deleting DB volumes or restarting unrelated project containers.
