# Ozzyl Billing — Cashier Full-Catalog Search Production Release
Date: **2026-11-08 (Asia/Dhaka)**. Status: **TECHNICAL PRODUCTION DEPLOYMENT PASS**.
Actual merchant keyboard/scanner/physical printer operator acceptance remains unverified.

## Exact source, image and rollback
- Current production source released from GitHub `main`: `77ec802406d297b12c98d9872f27120f4283bba1`. Non-force fast-forward source integration from `85dc478`; fullscreen billing and existing branding retained.
- New release image tag: `ozzyl-billing:release-77ec802-20261108`.
- Exact new runtime image ID: `sha256:c9f2a7fd441f0ae329bb7b7c480e24d4df4d24256ea2ab510a29a1b338592a57`, confirmed identical on `ozzyl-billing-app-1`.
- Prior working image (`sha256:db23e304eba438ef78207c4f24854b6eb19909f6e01626c6f273c22c40a5e534`) preserved at `ozzyl-billing:rollback-before-77ec802-20261108`. Manual rollback only after checking ongoing financial writes/schema compatibility.

## Implemented user behavior
- Normal checkout still eagerly loads at most 200 active products; name/SKU typed queries of 2+ characters are debounced by 250 ms and resolved using existing authenticated tenant-bound `GET /api/shops/:shopId/products?search=...&limit=8&status=active`. No new database migration or API endpoint.
- Server returns a maximum of 8 matching product cards per request; cashier cannot see inactive products, cost prices or Owner-only catalog summaries.
- UI cancels stale requests when shop, query, or checkout lock changes. While the remote result is pending, results are explicitly labelled “পুরো পণ্য তালিকা খোঁজা হচ্ছে…” and old 200-row results cannot be selected by premature Enter. On lookup error, fallback to the initially loaded rows is identified as partial.
- Both mouse selection and keyboard Enter add remote product ID, price, available stock and name to the existing draft via the same cart stock guards. Barcode scan remains separately supported.
- No invoice, revenue, refund, payment, Stock-in or Dealer Program runtime logic changed; no production customer data was created for this test.
- Bundle size: previous minified initial checkout ~502.98 kB, this release ~504.62 kB; minor JS growth from bounded search. This is not a field-measured p95 latency result.

## Local source QA (before deployment)
- `npm run build`: TypeScript / Vite / API PASS.
- `OZZYL_RETAIL_BROWSER_QA=product npx tsx scripts/verify-retail-qa.ts`: 2 Chrome PASS on Fastify+disposable PostgreSQL. Synthetic shop has 262+ products: a SKU missing from the first 200 is found by typing, Enter adds that product and click adds another deep product without posting an invoice. Catalog/receipt UI regression PASS.
- `npx tsx scripts/verify-retail-qa.ts`: **163 PASS / 0 FAIL / 4 environment-gated SKIP**, native isolated PG18, migration twice, cashier API search for deep product without Owner costs/totals, 653-product Owner pagination, stock/RLS/auth/idempotency. Local synthetic database restore PASS (28 tables / 22 forced RLS).
- `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts`: PASS permission/schema preflight, stock 7/7, ops 18/18, TypeScript/build.
- Full isolated Chrome regression: **16/16 batches, 32/32 spec files PASS**, 0 FAIL. Runs executed in 8 consecutive 2-batch groups; each group uses a new disposable PostgreSQL instance and RLS preflight. No GitHub Actions/hosted CI.
- `npm run restore:qa` PASS synthetic protected hashes; `npm audit --omit=dev --audit-level=high` returned 0 production dependency vulnerabilities.
- Generated screenshot/PDF fixtures and local `node_modules` not staged into GitHub.

## Predeploy release gate
- Production image before change: `sha256:db23e304eba438ef78207c4f24854b6eb19909f6e01626c6f273c22c40a5e534`, app healthy and local `/api/ready` PASS.
- Storage preflight `HEALTHY`: 496.53 GiB free (35.05%) on /data, above 20 GiB/5% thresholds.
- Encrypted production PostgreSQL+media backup `ozzyl-billing-2026-11-08T14-38-10.173Z-990bec55.pgc.gcm`: private R2 round-trip SHA256 MATCH, PostgreSQL restore PASS and media restore PASS with zero actual media objects/references.
- Source-specific independent predeploy restored-copy test PASS: migration twice, 17 historical financial metrics retained, 7/7 zero-integrity checks, two-tenant RLS probe, least-privilege app role and 11 original invoice records preserved; `productionDatabaseMutated=false`. Encrypted archive SHA256 `6fe3ec2b7367d1cb574e96eb34a4099682a17b16ad58b30d84c2edb9cb671c36`.

## Production runtime and postdeploy evidence
1. Built `docker build -f Dockerfile.pilot -t ozzyl-billing:release-77ec802-20261108 .` PASS from exact source SHA.
2. Saved old `ozzyl-billing:public` under rollback tag, pointed `public` at new image.
3. Guarded migrator: `MIGRATION_PASS applied=0 skipped=24 ledgerEntries=24 targetSchemaModified=false`, no live SQL schema modification in this release.
4. `docker compose --env-file .env.production -f compose.yml up -d --no-deps --no-build --force-recreate app`: PASS; PostgreSQL and Cloudflare tunnel containers not recreated. Running image ID equals expected `c9f2a7fd...`.
5. Local `GET /api/ready` returned `{"ok":true}`. Anonymous `/api/me` and anonymous shop products search both HTTP **401**. Live ledger and FORCE RLS counts remained **24 and 24**.
6. Public HTTPS Chrome `node scripts/public-check.mjs` PASS, homepage 200, direct signup 200, visible CTA and desktop/mobile signup form; no account/email/bill/payment created.
7. New post-deploy encrypted R2 backup `ozzyl-billing-2026-11-08T14-40-35.323Z-ac1393a7.pgc.gcm`: private R2 download SHA256 MATCH; PostgreSQL and media restore PASS, 0 actual media bytes/references.
8. Exact source independent postdeploy restored-copy test PASS: 17 financial metrics preserved, 7/7 zero-integrity checks, two-tenant RLS, least-privilege role, 11 original invoice records, production DB untouched by drill. Postdeploy encrypted archive SHA256 `29c7b6568deb8053229b3744b3be84b5648d96a3a90c136288b0c544a04b684d`.

## Remaining limitations
- Production read-only public Chrome smoke does not equal authenticated live Owner/Cashier product search UAT with a real 200+ product shop. Synthetic Chrome/PG verifies the logic; ask an authorized shop to test their actual cashier terminal.
- Real POS58/POS80 Bangla receipt and BLE/USB scanner hardware validation still pending. Do not claim hardware PASS.
- R2 backups have 0 actual media objects, so a **nonempty media restore** is not certified; daily logical backup is not point-in-time recovery.
- Owner Product Management uses offset pagination; concurrent edits may shift rows between pages. This release does not implement cursor pagination, offline mode, new warehouse/ledger systems or dealer program.
