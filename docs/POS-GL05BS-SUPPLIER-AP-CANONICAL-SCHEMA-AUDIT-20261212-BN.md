# GL-05BS — Supplier AP canonical migration audit (read-only)

**Audit date:** 2026-12-12. **Scope:** fix stale hardcoded schema receipt admission in the existing `scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs`. This is **not** a Supplier AP journal posting implementation or a new production application release.

## Root cause

GL05AW previously accepted only a manually enumerated list of 271–286 migration counts and corresponding last filenames. Healthy Production was at **299** migrations (canonical `313_pharmacy_reference_binding_suggestions.sql`) while the AP prerequisite `300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql` was still immutable and installed. The old audit falsely added `SOURCE_OR_SCHEMA_VERSION_NOT_ADMITTED`, conflating subsequent unrelated migrations with a missing AP source. All financial-admission conclusions remained NO_GO.

## Corrected independent source proof

`scripts/gl05bs-canonical-migration-proof.mjs` extracts the exact ordered canonical `MIGRATION_FILES` source list and verifies every **installed** `schema_migrations` receipt filename and SHA-256 against its source SQL. It requires a complete prefix of that manifest through the AP prerequisite (source index **286**), exact bounded ledger row count (maximum **500**), no unknown/duplicate/missing migration, and no receipt whose checksum differs from the immutable source.

The database read is **REPEATABLE READ, READ ONLY**, bounded to 501 receipts, and never reads merchant names, account secrets, patient details, cash records or PII. The raw SHA receipts are consumed locally and are **not printed**; the output contains only the boolean result, count, last canonical filename and failure category. A later canonical migration is accepted only if **all** installed receipts still match their original files.

**Accounting and security are unchanged**: Current mapping ≠ independent approval. Installed private AP DB functions ≠ authorized posting. Generic app GL writer grants remain denied, FORCE RLS required, bank/payment settlement unverified and `canPostJournal:false` always.

## Actual tests / live check

- `node --test tests/gl05bs-canonical-migration-proof.test.mjs tests/gl05aw-supplier-ap-journal-gate.test.mjs`: **16/16 PASS**.
- Authentic checked-in canonical source fixture **286/286** and **299/299** PASS, simulated canonical next migration **300/300** PASS when checksum matches.
- Intentional modified digest, missing file, wrong count, duplicate/rogue filename, missing SQL bytes, malformed manifest and prerequisite not yet installed all **fail closed** in isolated pure tests.
- `node scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs --live-readonly`: expected **exit 2, NO_GO** on real Production, `canonicalSchemaProof.verified:true`, `verifiedCount:299`, `currentMigrationFile:313_pharmacy_reference_binding_suggestions.sql`; previous false `SOURCE_OR_SCHEMA_VERSION_NOT_ADMITTED` no longer reported.
- Real Production read-only aggregates at the check: Supplier AP receipts **0**, payables **0**, recorded payments **0**, returns **0**, GL journals **0**, valid AP account mappings **0**. PostgreSQL schema **299**; no Production changes.
- No production schema migration, stored business approval, payment confirmation, financial grant, ledger DML, new runtime image or web changes.

## Remaining requirements

To make a real Supplier AP Financial GO decision, obtain actual authenticated shop purchase/receiving and AP history, the current revision-correct Liability and related account mapping approved under a documented independent accounting policy, exact source-linked journal/audit and return/refund reconciliation, and independent cash/bank/provider disbursement evidence. The application must have a specifically reviewed, restricted posting admission, separate from this diagnostic script. **Do not fabricate or treat empty finance tables as reconciliation success.**

The GL05BS checker fixes a **diagnostic false positive**, not any of these financial prerequisites. **Full Supplier AP Financial Posting remains NO_GO**.
