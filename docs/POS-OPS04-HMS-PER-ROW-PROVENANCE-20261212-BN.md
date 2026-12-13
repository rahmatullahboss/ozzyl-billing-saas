# OPS04 Phase 12 — HMS per-row source provenance gate (2026-12-12)

**Status:** source-only / offline verification. No HMS licence, real export, external reviewer signing key, live medicine import, Pharmacy activation or new database migration.

## Why the previous whole-export gate was not enough
HMS `master_drugs` combines initial WSAyan/medicinedb source and later optional MedEx lookup caches. No reliable per-record source-rights discriminator is present in the current HMS master. A single signed dataset-level review does not prove that every member of a mixed-origin export has commercial redistribution permission. This change **requires a separate signed line-by-line provenance ledger** before either initial import or later reference-price refresh can reach PostgreSQL.

## Exact new admission requirement
- `scripts/import-hms-medicines.mjs` and `scripts/stage-hms-medicine-refresh.mjs` accept `--signed-row-provenance=/private/rows.json`. Import `--apply` and staging require the existing explicit owner approval, exact count+SHA, prior signed dataset rights review, independent trusted Ed25519 public key **and** the new signed row ledger. An unapproved dry-run with no signatures remains available for *local validation only*, not publication.
- The new record proof is **scope-bound** to `HMS_MASTER_DRUGS`, the exact NDJSON SHA256, the SHA256 of the separately signed rights-review file, expected row count, and every normalized row's `sourceKey` + domain-separated `recordSha256`. Every row must match the **existing strict HMS projection** (brand, generic, strength, form, manufacturer, pack and exact minor-unit price); missing, extra, duplicated, unordered or altered identities are rejected.
- Every row also declares `originType` (`INDEPENDENT_PRIMARY_RECORD` or `LICENSED_THIRD_PARTY_RECORD`), `originName`, `originRecordId`, and `rightsEvidenceRef`. A third-party row is rejected under a dataset review that claims only independent primary collection. Explicitly MedEx/WSAyan/medicinedb-named rows cannot be designated independent primary records. This cannot identify cleverly concealed origins; human/legal review is still mandatory.
- The ledger signature is Ed25519 using the **same separately administered trusted reviewer public key** as the whole-export review, with a distinct `OZZYL_HMS_ROW_PROVENANCE_V1\n` signing domain and stable field order. No production signing key is created, stored in Git or supplied by this code. Maximum 100,000 entries/48 MiB signed proof; each file must be a regular non-symlink file stable from opening through reading.
- A positive signed proof attests only *who reviewed which exact source row and what they claimed*. It cannot confirm that the licence is genuine, that a price is up to date, DGDA approval, OTC legal class, stock provenance or dispensing permission. The CLI and staging outputs continue to report `commercialRightsIndependentlyConfirmedBySoftware:false`; no price is auto-published.
- Source-only changes: `src/pharmacy/hms-row-provenance.mjs`, reused importer/staging CLI, synthetic fixture + regressions. No new SQL and **no change to Production app, stock, billing, financial writers or 299 migration ledger**.

## Independent reviewer input format
Canonical ledger JSON requires precisely `schemaVersion`, `dataset`, `exportSha256`, `sourceRightsReviewDigest`, `expectedSourceRows`, `records`, `signature`. The sorted `records` list uses exactly:
`sourceKey`, `recordSha256`, `originType`, `originName`, `originRecordId`, `rightsEvidenceRef`.

- For each export row: run the existing `mapHmsMedicineRow` projection; compute `recordSha256=SHA256("OZZYL_HMS_ROW_IDENTITY_V1\\n" + JSON.stringify(projectedTuple))`; write distinct source-origin and evidence references from independent audit, not source guesses. Preserve original reviewer documents outside the import repository.
- Sign `OZZYL_HMS_ROW_PROVENANCE_V1\n` + JSON.stringify of the six proof fields in the exact above order; each row is serialized in the six-field order. Sign the bytes with a separately safeguarded Ed25519 private key; add base64 `signature`. Use the already deployed reviewer public key through the secured operator environment. This document provides **no source approval, test signer or blanket commercial grant**.
- The initial import remains fully blocked if unknown-origin/third-party-derived records lack appropriate upstream rights. Do not turn an expired/unknown source into primary evidence merely to pass a technical check.

## Commands only after a verified lawful source exists
```bash
node scripts/import-hms-medicines.mjs /private/approved-medicines.ndjson --dry-run --expect-source-rows=N --approved-export-sha256=HEX64 --signed-rights-manifest=/private/dataset-rights.json --signed-row-provenance=/private/row-provenance.json
```
A future approved initial `--apply` is a separate privileged action requiring `OZZYL_HMS_MEDICINE_IMPORT_APPROVED=yes` and the existing owner-only database URL. Price refresh uses `stage-hms-medicine-refresh.mjs` with exactly the same two signed evidence paths and its separate read-only `ozzyl_app` session; no autonomous scheduler is enabled.

## Focused tests and release evidence
- `node --test tests/hms-row-provenance.test.mjs tests/hms-source-rights-review.test.mjs tests/hms-medicine-import.test.mjs tests/hms-import-reconcile.test.mjs tests/hms-reference-refresh-stage.test.mjs` — **31/31 PASS**, including exact identity/price digest, signed scope, missing/duplicate/foreign/unordered rows, third-party-grant denial, symlinks and clinical-data rejection.
- `env -u CI NODE_ENV=test node --import tsx scripts/ops04-pharmacy-price-canonical-http-pg18-qa.mjs` — real isolated PostgreSQL 18 canonical migration apply/replay **299/299 PASS**, source admission, strict role and real platform HTTP **11/11 PASS**.
- `npm run typecheck` plus `git diff --check`.
- Synthetic Ed25519 keys exist **only in disposable test processes**. Actual external source rights and row provenance are still unverified; **Pharmacy dispensing remains OFF**.

## Main integration receipt
- Implementation commit: **`edc47521`**. Clean non-force merge into refreshed Main: **`9d9127052038d4b9e57b872d704c7f388c75f3f5`**; intervening GL05BT changes retained with no conflicts. Combined Main TypeScript and source tests 31/31 PASS. Previous isolated PG18 299/299 and HTTP 11/11 evidence remains applicable because no Pharmacy SQL/API runtime changed during integration.
- Status **MERGED / OFFLINE PER-ROW PROVENANCE VERIFIED_LOCAL**. This is not a Production app deployment or HMS data import. The last Production app remains its prior healthy Pharmacy Readiness image, existing 299 migrations remain unchanged, and Pharmacy activation stays OFF.
