# Retail SaaS — Release Recovery Gates and Operational Evidence

**Date:** 2026-11-06, Asia/Dhaka
**Project:** `rahmatullahboss/ozzyl-billing-saas`
**Scope:** Expense + Retail R01–R09 + Print Profile + compact Settings.
**Owner direction:** One permanent Fastify/PostgreSQL/React billing SaaS, no Hono migration.

## Verified work on the dedicated host (not a production deployment)

- Existing production app/PostgreSQL/Cloudflare Tunnel were running and Compose reported
  app + DB healthy before preflight.
- Existing encrypted production PostgreSQL backup script uploaded one fresh AES-256-GCM
  archive to private R2 on 2026-11-06. R2 download SHA-256 matched the locally
  encrypted archive and independent disposable PostgreSQL restore PASS.
- The downloaded production-backup archive was **decrypted only in memory** and
  restored to a different random Docker PostgreSQL 18 container published on a
  localhost-only ephemeral port. Current candidate migration runner was invoked
  **twice**; both attempts PASS. Seven pre-existing financial/accounting
  fingerprints were unchanged, 16 candidate tenant tables had forced RLS,
  `ozzyl_app` had no superuser/BYPASSRLS, and expense reconciliation PASS.
  **No live DB migration occurred.**
- Product-media host storage was provisioned as a private directory outside Git:
  `/data/pos/ozzyl-billing-private-media`, UID/GID 1000, mode 0700.
  Docker Compose with the product-media overlay passed config validation.
  Existing production application was not restarted and upload remained disabled.
- Encrypted product-media archive to the **private R2 backup bucket**, independent
  download/decryption/checksum/restore: PASS for the currently empty media directory.
  A separate synthetic **one-WebP-object** QA archived and restored a real 80-byte
  image, with matching checksum, outside the production media directory.
  R2 is for *encrypted backup*, never as a public product-image CDN.
- The production `.env.production` is a symlink; the actual credential file target
  has owner-only 0600 permissions. Its existing secret contents were not logged.
  A private `BILLING_MEDIA_HOST_DIR` path was added to the existing environment.
- Local Retail database verification now uses one exported `REPEATABLE READ` snapshot
  both for source table fingerprints and `pg_dump`. An independent temporary
  PostgreSQL 18 restore verified **21 tables and 16 forced-RLS tables** including
  Category, Media metadata/events, Refunds, Tax, Stock, Expense and Print Profile.
  This removes the old source-before-dump race as a cause of false mismatch.
- Super Admin list supports optional stable created-at/id keyset cursor pagination;
  legacy page/offset API is preserved. Browser UI uses cursor navigation.
- Media metadata delete/replace is immediate from the API, but old private immutable
  object bytes are retained until a verified combined DB+media backup retention
  process can safely reclaim them; unreferenced objects remain inaccessible by
  authenticated product image API. **No automatic garbage collector is introduced.**
- Candidate local tests: isolated PG migration twice, independent authored security
  suites, snapshot restore, TypeScript, production build, dependencies, POS/Billing/
  Expense/Refund/Print browser tests. Counts and exact SHA to be frozen after
  synchronization with current `main`.

## Backup chain to use after release

`node --env-file=.env.production scripts/backup-offsite.mjs`

The candidate script checks encrypted production DB backup, private R2 download,
checksum, and independent PostgreSQL restore. When `BILLING_MEDIA_HOST_DIR` is set,
it **also requires** encrypted media R2 backup, independent byte restore and active
media-metadata/file SHA reconciliation. It must fail closed if active DB metadata
references a file missing from the archive.

`compose.retail-media.yml` must accompany production Compose, and media storage
must be private, durable and writable by runtime UID/GID 1000. No media uploads may
be enabled unless the joint backup completes against the newly migrated schema.

## Still not certified

1. The production application/schema has **not** been migrated or switched to this candidate.
2. Before schema migration, the live `product_media` metadata table is not deployed;
   the empty production media archive therefore cannot yet report
   `mediaMetadataReconciled: true`. Re-run joint backup after schema activation.
3. Independent R10/R11 sign-off on the **newly fixed and main-synchronized RC**,
   plus print-device/real-Bluetooth/Google-provider UAT, remains necessary.
4. Unreachable private media objects need an explicit retention/secure-GC policy
   after daily backup history and rollback retention are settled.
5. Production backup object retention/alerting and daily unattended media+DB
   cron runs must be observed; a one-time R2 round-trip is not a substitute
   for ongoing monitoring.
6. Vite still warns of a >500 KiB client chunk; this is a performance finding,
   not a financial-integrity failure.

**Verdict:** QA and recovery gates improved substantially; production remains
NO-GO until final independent review and operational activation checks.
