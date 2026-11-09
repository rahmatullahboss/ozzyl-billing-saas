# Product image upload — browser WebP, private Docker storage, VPS portability

**Scope:** Ozzyl Billing (Fastify/React/PostgreSQL), 2026-11-08.
**Status:** source-level candidate + local focused tests; NOT a statement that production image uploads are active.

## Confirmed causes and corrections

1. The product-image dialog reused `stock-modal-*` styles but `stock-labels.css` was loaded lazily with the barcode preview, so a photo dialog opened first could render as an unstyled in-page block. The catalog now loads the modal rules before presenting any modal and portals the photo dialog into `document.body`.
2. The old browser form sent the original file. The client now decodes and recompresses **every accepted JPEG/PNG/WebP**, including existing WebP, into a new WebP file **before** making a network request. Maximum original 24 MiB, target longest edge <= 1024px and upload <= 512 KiB. Iterative quality/edge reduction and explicit errors if WebP is unsupported or compression cannot meet the limit. A preview, progress and size comparison are displayed.
3. The server remains authoritative: authenticated owner-only upload, tenant authorization, idempotency, magic-byte/type validation, Sharp full decode/re-encode to WebP, metadata hash and private object-key filename. Do **not** replace it with direct static hosting, data URLs in the database or an unauthenticated public directory.
4. The source already has `compose.retail-media.yml`, but it is intentionally opt-in. Running Compose without the overlay and private host bind returns `MEDIA_STORAGE_NOT_CONFIGURED`. **Deployment is a separate operational step.**

## Mandatory production activation gates — dedicated Docker host only

- Work from the **current** tested `main` and the production release runbook; do not assume this QA folder is main.
- Verify existing app+DB health, current migrations (including product media table), image route/role security, and the private volume directory. Never run a migration or backup against another project or bypass the independent restore gate.
- Media host path is **outside the Docker image and PostgreSQL volume** (for example, `/data/pos/ozzyl-billing-private-media`). Use an absolute non-symlinked directory owned by runtime UID/GID 1000 with mode `0700`; files use `0600`. The existing provisioning script only permits the configured dedicated-host path. Never mount a public static folder or ephemeral `/tmp`.
- Keep `BILLING_MEDIA_HOST_DIR` in the protected production environment (do not commit secrets). Set it to the exact durable host path. The overlay sets `OZZYL_MEDIA_STORAGE=local` and `OZZYL_MEDIA_DIR=/app/product-media` and uses a bind mount with `create_host_path: false`.
- **Before** changing production containers, run the encrypted off-site PostgreSQL + product-media backup and its independent restore using the existing audited `scripts/backup-offsite.mjs` and current production environment. Abort on any failure.
- Validate effective Docker Compose with both files; **then**, and only after clean release QA, update the running app with both Compose files:

```sh
docker compose --env-file .env.production -f compose.yml -f compose.retail-media.yml config --quiet
docker compose --env-file .env.production -f compose.yml -f compose.retail-media.yml up -d --no-deps app
```

- Recheck `/api/ready`, tenant isolation and owner-vs-cashier security. With an authorized synthetic/test product, upload a real image and verify GET returns `image/webp`, the image survives app restart, and the private host directory stores the bytes. Run a **second** encrypted DB + media backup and independent restore; require **nonzero** real product image references, `mediaMetadataReconciled=true`, hashes MATCH and a verified restored image. An empty-store or synthetic-only restore is not sufficient for production certification.
- Keep original/superseded private media objects until backup-aware retention is verified. Never delete or `docker compose down -v` a live DB/media volume to deploy.

## Moving the project to a VPS without losing photos

**Moving only the Git repository or Docker image does not move images or PostgreSQL data.** Treat a deployment as three separately recoverable parts:

1. Application source/config + protected production secrets (transfer over an encrypted channel; never commit secrets).
2. A consistent PostgreSQL backup with an independently tested restore, including `product_media` and `product_media_events` metadata.
3. The entire private `BILLING_MEDIA_HOST_DIR` directory, including older WebP objects needed by retained DB snapshots. Use owner-preserving transfer, e.g. `rsync -a --numeric-ids` over SSH, or recover from the encrypted R2 media archive. Keep it non-public, mode `0700`.

On the destination, provision the private host path, restore PostgreSQL **and** media together, update the absolute `BILLING_MEDIA_HOST_DIR` path, mount both Compose files, and verify active metadata object's SHA-256 against actual restored files. Test owner upload, read, delete metadata, tenant access and restart persistence before switching the public tunnel/DNS.

The existing encrypted R2 backup is a **recovery copy**, not the live image-serving location. Backups must continue to cover both DB and media after enabling uploads. The current media archive implementation has a 128 MiB archive ceiling; review/upgrade it before image volume grows near that limit or the scheduled backup would fail closed.

## QA evidence and remaining release gate

- Source candidate was integrated from GitHub main `2768de44bdf88e296dd3029b5ee5dffb80058518`; main later advanced with a docs-only device certification update. Product-photo changes remain on an integration branch until the final local-main release gate passes.
- The browser image editor, dialog containment and uploaded WebP RIFF bytes were checked using an authenticated synthetic shop in Playwright Chrome: **PASS**. The image endpoint was mocked; this does not certify production storage.
- Server-side Sharp now uses adaptive output quality/resolution when a noisy valid WebP would exceed 512 KiB; the high-entropy real WebP regression test PASS.
- Exact integration checkout QA in two random disposable PostgreSQL databases (ports 55492/55502) with migration 028: **139 Node PASS / 0 FAIL / 26 SKIP**, TypeScript PASS, production build PASS. A separate real product-media API/RLS integration on its own disposable PostgreSQL database: **5 PASS / 0 FAIL / 0 SKIP**. All disposable databases removed.
- Existing shared QA has migration 023 baselined without its reservation grant and 100 duplicate SKU groups blocking migration 028. No shared records/grants changed. Another isolated QA server records `029_pharmacy_mode.sql`; no colliding 029 migration was included with this photo fix.
- All 16 of 16 Playwright Chrome batches (32 browser specs) PASS with per-batch disposable DBs, including the photo UI spec (mocked upload). Ops tests **18/18 PASS**, production dependency audit **0 vulnerabilities**, `/data` capacity preflight PASS.
- Dedicated host media directory `/data/pos/ozzyl-billing-private-media` verified **READY**, UID/GID 1000, mode 0700. Running Docker app is healthy but has **0 media bind mounts**; production photo uploads therefore still fail.
- A fresh encrypted production DB+media backup was uploaded to private R2, downloaded and independently restored with checksum MATCH and **OFFSITE BACKUP PASS** on 2026-11-08 23:53 UTC. Existing production image objects/references **0/0**. This proves an empty-store restore, not the required nonempty real media recovery.
- Before declaring live photo success: latest-main local merge, production schema/rehearsal checks, Docker persistent bind mount activation, authenticated real upload/read/restart persistence, and **nonempty real DB+media** independent restore with verified metadata SHA-256. Current media archive cap is 128 MiB; monitor and expand before the live archive exceeds it.
