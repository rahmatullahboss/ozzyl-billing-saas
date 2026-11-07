# Ozzyl Billing — Gated QA close-out and nonempty synthetic media restore

**Date:** 2026-11-07 (Asia/Dhaka). **Base:** `af233b8`. **Scope:** test harness and isolated backup verification only. No application/financial/schema changes; no production merchant media or database write.

## Why the default suite still shows 4 SKIP

The standard `npx tsx scripts/verify-retail-qa.ts` creates a unique disposable PostgreSQL database and runs **104 tests: 100 PASS, 0 FAIL, 4 intentional SKIP**, plus migration twice and local restore PASS. The four gated tests are:
- R06 audit real-DB test (must run in its own isolated audit runner).
- R02 media PostgreSQL integration (requires a separate one-time disposable R02 database).
- R10 Chrome matrix (requires explicit opt-in because it opens local browser/API fixtures).
- R10 specialized R02/R06/R09 runner (requires explicit opt-in).

The SKIP entries are *safety gates*, not presumed passes. The present branch executed the following opt-in suites separately, without using live production data:

| Explicit gate | Result |
|---|---|
| `R10_BROWSER_QA=1 npx tsx --test tests/retail-regression.test.ts` | R10 Chrome matrix PASS (isolated DB, retail flow and mocked Bluetooth printer packet failure). Parent's unrelated two gates remain marked SKIP. |
| `R10_SPECIALIZED_QA=1 npx tsx --test tests/retail-regression.test.ts` | Parent specialized gate PASS; nested R06 **3 PASS/0 SKIP**, R02 **4 PASS/0 SKIP**, R09 **10 PASS/0 SKIP**. Parent's other two gates remain SKIP. |
| Standard `npx tsx scripts/verify-retail-qa.ts` | **100 PASS, 0 FAIL, 4 gated SKIP**, isolated DB migration replay and restore PASS. |

## Actual blocker found and corrected

Previously, the R10 specialized gate used fixed `ozzyl_retail_r09_qa` database. If the DB existed (possibly another agent's), the runner emitted a diagnostic and returned early, producing a misleading outer PASS without executing R09. We did **not** remove or reuse the existing database.

Now it creates a random `ozzyl_r08_qa_<16 hex>` disposable PostgreSQL database for R09, passes the explicit `OZZYL_INTEGRATION_QA=1` and R09 QA flags, and drops only the database it created. R09's original hostname/role/database-name safety guard is **unchanged**. The nested runner now requires **zero SKIP** and **zero FAIL** whenever it executes a gated child test. No production tax activation.

## Synthetic nonempty private R2 media round trip

The new opt-in `scripts/verify-nonempty-media-r2-qa.mjs` uses a throwaway, permission-restricted folder under the isolated Billing checkout and creates **one valid 20×20 WebP object**. It invokes the existing audited `backup-media-offsite.mjs` with `BILLING_MEDIA_SYNTHETIC_QA=1`. This uses the protected backup encryption key but sends the encrypted object only to the private R2 **`qa-media/`** prefix, downloads the encrypted archive, verifies SHA-256 and AES-GCM decryption, and restores the original bytes into an independent temporary directory. It removes local synthetic test artifacts. The remote QA-prefix archive is retained as a private test artifact; no production R2 media object is deleted.

**Real execution:** `PASS`, **1 object, 72 image bytes, R2 checksum MATCH, isolated file restore PASS**; script reported `productionMediaRead:false`, `productionMediaModified:false`, and `productionMetadataReconciled:false`.

**Critical limitation:** This proves the *nonempty encrypted R2 file round-trip path*, not an actual product-photo restore from production. The active production media store had **0 objects/0 metadata references** at the last verified release. This synthetic mode deliberately skips live database metadata reconciliation. Real nonempty DB+media joined recovery and actual hardware/merchant UAT remain OPEN.

## Safety / deploy scope

- No production DB queries or writes, no new migration, queue, worker or media migration, no Docker app recreation.
- CI-style tests and synthetic R2 checks must explicitly opt in; default `npm test` never reaches R2.
- No credentials, real personal data or product images are printed or committed.
- **Executed:** test-only commit `14b672b` fast-forward merged into `main` and non-force pushed to GitHub. No production runtime/container/schema redeployment.
- **Post-push read-only checks:** public Billing homepage/signup smoke PASS (HTTP 200, 15-day trial); `/data` storage HEALTHY with about 120.18 GiB free (8.72%); backup and watchdog cron alignment both `ALREADY_ALIGNED`; existing scheduled watchdog log showed 16 entries with recent backup/storage HEALTHY and no alert needed.
- Remaining real merchant media and physical printer limitations above are not closed by the synthetic run.
