# OPS04 — HMS medicine master import integrity (2026-12-12)

**Scope:** harden the existing owner-operated offline `scripts/import-hms-medicines.mjs`; no second import engine, no new table, no POS checkout/stock/price mutation, no live HMS/DGDA/MedEx fetch.

## What changed
- A duplicate `source_key` now rejects an export in **both dry-run and apply**, even when the duplicated row is otherwise identical. The dry-run still prints aggregate duplicate counts for troubleshooting, exits nonzero and imports nothing.
- An optional `--approved-export-sha256=HEX64` or `--expect-source-rows=N` passed to dry-run is **checked**, not silently ignored. Apply still requires independent count + SHA, `OZZYL_HMS_MEDICINE_IMPORT_APPROVED=yes`, and an explicit owner DB connection. Duplicate modes or attestations are rejected before reading the file.
- Export input must be an ordinary, non-symlink, nonempty `.ndjson` file, at most **32 MiB** (same as the refresh staging limit). Input is opened with `O_NOFOLLOW`; file descriptor, path identity, size and high-resolution modification time must remain stable from open through processing.
- Unexpected columns (including patient/prescription keys), invalid identity, duplicate/conflicting keys and excessive line counts remain rejected by the existing strict shared projection. An initial HMS reference import is *reference-only*; `source_verified=false` and no independent DGDA/legal/dispensing authority is granted.
- Exact-source replay preserves previously verified metadata and must not mutate changed identity or price: the existing insert-on-conflict-no-op is followed by full-field database reconciliation in the **same transaction**; drift triggers rollback. The existing separate price-preview/publication workflow still requires platform-admin authorization and immutable history.
- No database schema, Docker image or production merchant/catalog update is involved in these CLI-only changes. The earlier Production Pharmacy Readiness UI remains live and Pharmacy dispensing remains **OFF**.

## Focused acceptance (disposable data only)
- `node --test tests/hms-medicine-import.test.mjs tests/hms-import-reconcile.test.mjs tests/hms-reference-refresh-stage.test.mjs` — **21/21 PASS**. New negatives cover identical duplicate IDs, SHA mismatch and row-count mismatch in dry-run, repeated flags, symlinked file, oversized source, and apply refusal *before* attempting a DB connection.
- `env -u CI NODE_ENV=test node --import tsx scripts/ops04-pharmacy-price-canonical-http-pg18-qa.mjs` — isolated PostgreSQL **18**, canonical migration apply+replay **299/299**, **11/11 PASS**. Added actual offline importer dry-run, explicit approval denial, approved apply, identical replay and changed price refusal with unchanged database rows and unverified metadata. Existing platform price history, RLS, tenant isolation and privilege tests also passed.
- `npm run typecheck` — **PASS**.
- Source location: task branch `ops04-hms-import-hardening-20261212`, based on reviewed Main `853b688f954f43b4d98e565549e0bf2c2014d4e7`. Non-force Main integration **`75366e19`** complete; this is source/CLI-only, not a Production app image change.

## Owner-operated path (only with independently authorized master export)
1. Obtain an export restricted to the approved `master_drugs` / generic / company non-clinical fields. Independently verify source rights, provenance, row count and exact file SHA-256; no patient, invoice, encounter, prescription or diagnosis data.
2. Execute read-only validation before supplying any owner DB URL:
   `node scripts/import-hms-medicines.mjs /private/approved-medicines.ndjson --dry-run --expect-source-rows=N --approved-export-sha256=HEX64`
3. Stop if the exit code is nonzero, if rejected/conflicting/duplicated source keys exist, or if the export is not separately authorized. Import into a reviewed isolated PostgreSQL database and audit exact output before any separately approved production data import.
4. Real import requires the existing protected owner-only switch and DB connection and should not be executed merely because this code or the readiness panel is live.
5. Price changes after import are **not** performed by a re-import. Use the independent HMS-refresh staging and verified Platform Admin Price Center. Printed batch MRP remains the original supplier-GRN evidence, never inferred from HMS price.

**Outstanding:** approved real HMS export and exact provenance attestation, independent regulatory/product verification, operator approval and actual shop/device acceptance. No production source records were read/imported, and no Pharmacy activation is authorized by this work.
