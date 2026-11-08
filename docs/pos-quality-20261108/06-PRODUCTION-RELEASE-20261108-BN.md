# Ozzyl Billing — POS Wave 1 / P1 Production Release (2026-11-08, BD)

**Release status: TECHNICAL DEPLOYMENT PASS; AUTHENTICATED MERCHANT/HARDWARE UAT PENDING.**
**Public endpoint:** https://billing.ozzyl.com
**GitHub main source:** `fb0f22af4554068f94d59571cbfdd4d8d8115d3c`
**Docker release tag:** `ozzyl-billing:release-fb0f22a-20261108`
**Verified runtime image ID:** `sha256:447cc7dc2578f8f4e793736b702e0a36c582459d9cf8a275e1eb596c9d38b2c8`
**Prior runtime:** `sha256:010db7fee04018d7398dec6317bd56d8b3db4c921f2cccb8359b5525c8ab4a76` retained as `ozzyl-billing:rollback-pre-fb0f22a-20261108`. Rollback requires finance/schema compatibility review; do not blindly revert an image after new financial writes.

## What deployed
1. Scan & quick-add: validate aggregate tracked cart quantity against available stock after subtracting existing reservations; server remains stock authority.
2. Invoice POST succeeded / receipt GET failed: show committed bill with GET-only receipt recovery, prevent duplicate bill POST. Unknown POST result retains original idempotency key; block fresh-bill reset until resolved.
3. Temporary Hold/Recall of up to 5 drafts per tab, explicitly not saved on server, not reserving inventory; no overwriting nonempty current draft.
4. Session/identity/permission change: previously loaded private held drafts/shop state cleared, no transfer to a new principal.
5. Code-split lazy-loading of secondary views; main minified JavaScript bundle approximately 660 kB → 502 kB, measured size only, not a production p95 latency claim.
6. No database SQL migration, SaaS subscription collection/ledger change, dealer program modification or new server API in this release.

## Pre-release source QA
- Exact candidate branch tested locally; `main` fast-forward non-force from `0d6344f6051e7b8977584d8d394cd1bd2436147c` to `fb0f22a`.
- Isolated PostgreSQL backend: **155 PASS / 0 FAIL / 4 environment-gated SKIP**.
- Full Chrome+Fastify+disposable PostgreSQL: **16/16 batches PASS, 31/31 browser spec files**. Browser test counts are distinct spec files, not necessarily distinct test cases.
- Cart stock: 7 PASS; ops: 18 PASS. Receipt and Hold synthetic browser tests PASS.
- `npm run build` PASS; production dependency audit `npm audit --omit=dev --audit-level=high` 0 vulnerabilities.
- Default shared QA DB had historical `handover_read` permission drift, not overwritten; new strictly-local disposable QA runner passed canonical grants and FORCE RLS.

## Pre-deploy recovery & operations
- **Encrypted production R2 backup** from authorized live checkout:
  `ozzyl-billing-2026-11-08T10-32-10.290Z-5425368a.pgc.gcm`, R2 download SHA256 checksum MATCH, PostgreSQL restore PASS, media restore PASS (0 objects/0 active references).
- New candidate source `fb0f22a` independently restored this production backup in disposable loopback-only PostgreSQL: 17 retained financial metrics, 7/7 integrity checks zero, two-tenant RLS probe PASS, least-privilege app role PASS; no production DB mutated by drill. Encrypted archive checksum SHA256 `c6ee04329a4e81741fed76425a5a1a33804b3515ed7f0f0ce9470f80777a3118`.
- Disk capacity preflight `HEALTHY`: 506.53 GiB free, 35.76% available, above 20 GiB / 5% thresholds.
- Built from clean source worktree `fb0f22a` with `docker build -f Dockerfile.pilot -t ozzyl-billing:release-fb0f22a-20261108 .` PASS.
- Saved old image with rollback tag before replacing `ozzyl-billing:public`.

## Production rollout commands and evidence
1. `docker compose --env-file .env.production -f compose.yml --profile setup run --rm --no-deps migrate` — `MIGRATION_PASS applied=0 skipped=23 ledgerEntries=23 targetSchemaModified=false`.
2. `docker compose --env-file .env.production -f compose.yml up -d --no-deps --no-build --force-recreate app` — PASS. Existing postgres container and tunnel were **not recreated**.
3. Inspected running `ozzyl-billing-app-1` image ID and verified it **equals** the exact release image `447cc7dc...`; Docker container HEALTHY, PostgreSQL HEALTHY, Cloudflare tunnel running.
4. Local readiness `GET http://127.0.0.1:18788/api/ready` — 200, `{"ok":true}`.
5. Local public config — signupAvailable true, 15-day signup trial. No production financial or signup write performed.
6. HTTPS Chrome `node scripts/public-check.mjs` — PASS: landing homepage 200, direct signup 200, CTA navigates, responsive desktop/mobile form shown. No account, invoice, email or payment created.
7. Anonymous `GET /api/me` → 401. Anonymous protected shop report → 401.
8. Read-only live PostgreSQL catalog: 23 canonical migrations, 24 FORCE RLS tables.

## Post-deploy recovery verification
- New encrypted R2 archive `ozzyl-billing-2026-11-08T10-37-35.497Z-a34fc9d6.pgc.gcm` — checksum MATCH, PostgreSQL restore PASS, media restore PASS, 0 media objects / 0 active references.
- From exact new candidate source, independent restored-copy preflight PASS, 17 financial baselines unchanged, app role least privilege, two-tenant RLS probe, 7/7 financial integrity checks zero, 11 original invoices preserved; `productionDatabaseMutated=false` in drill. Encrypted archive SHA256 `ce9a9c82b07dc330d645130d7f0b296bfcfd93e654e9ee9eb0b2c8e6dc0677a1`.
- Preflight verified 20-table original financial RLS set; direct live catalog separately counted 24 forced-RLS tables.

## Remaining limits (NOT claims of PASS)
- Authenticated live Owner/Cashier shop UAT using explicitly approved synthetic transactions not run. Avoid touching real merchants or inventing outcomes.
- Physical POS58/POS80 Bangla glyph, cutter, wired/Bluetooth scanner, A4/A5 test not performed.
- Both archives have **0 live media objects / 0 refs**: nonempty product-image media restore cannot be certified from these archives. Do not infer a nonempty restore PASS.
- Historical PITR/load/latency benchmark F2/F3/F5/F6 remains unproven.
- Do not infer a measured p95 speed improvement from bundle reduction.

## Operator next checks
Use a permitted synthetic shop and actual hardware to test owner+cashier billing, one barcode repeat, save/receipt recovery, held draft, refund/due/print, and auth revocation. Check device-specific paper rendering and logs. Never manufacture a live financial transaction merely for report-writing.
