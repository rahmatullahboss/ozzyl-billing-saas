# Agent 11 / A00 handoff — G09 Batch, Expiry, FEFO + G18 Pharmacy (2026-11-11)

**Decision: HOLD runtime integration / NO production enablement.**

## Verified code provenance

- Original candidate audit remote `main` `627fd769ecb8ea3c61c8daa5fb00175e4c4591f0`; safe-foundation branch created from later main `6755a5f5c69abedf57ed0bc0194e98a8e6f6e9df` without merging the diverged Pharmacy candidate.
- Candidate `feat/quick-sale-pharmacy-hms-catalog-20261108` diverged: 31 ahead / 381 behind. Never merge wholesale.
- Candidate additions: `sql/029_pharmacy_mode.sql`, `src/pharmacy/pharmacy-routes.ts`, `pharmacy-service.ts`, MedEx adapter, `web/PharmacyPanel.tsx`, importer, focused tests.
- Current main manifest already binds version `029` to `029_catalog_measured_units.sql`; `054_marketing_consent_events.sql` and `055_cogs_evidence_sidecar.sql` are present. Dealer integration plans `056–058`; `059` is a consent candidate. No permanent pharmacy version reserved.
- Main has shared `src/app.ts` billing, `src/retail/refund-repository.ts` full refunds, tracked returns/partial returns, `src/order-delivery-repository.ts`, `src/stock-repository.ts`, `web/BillingWorkspace.tsx`. These are the authorities: no duplicate checkout, customer, invoice, inventory, database or Android shell.
- Importer and dry-run tests in this task branch are **source-only, not merged/deployed**. Identical GitHub-fetched importer and test files were copied into isolated `/data/pos/agent11-qa-20261111`, and `node --test tests/hms-medicine-import.test.mjs` executed locally: **5/5 PASS** (exit 0, 2026-11-11). This covers offline dry-run input validation and the apply authorization gate only; no database writes. The QA checkout exposed by the POS workspace was on archived `feat/hono-cloudflare-native`, not current main; PG18, browser, migration, RLS, DB import, end-to-end and full integration tests remain **NOT RUN**.

## Source-only safety additions and local test evidence

- Strict non-PHI HMS importer: `scripts/import-hms-medicines.mjs`, with `tests/hms-medicine-import.test.mjs`; immutable repeat-import field reconciler `src/pharmacy/hms-import-reconcile.mjs`, tested by `tests/hms-import-reconcile.test.mjs`. Previously verified records cannot be overwritten by HMS source refresh.
- Pure FEFO batch allocation and original-sale batch partial-return planner: `src/pharmacy/fefo-allocation.ts`, with `tests/pharmacy-fefo-allocation.test.mjs`.
- Fail-closed server-trusted legal class and prescription/restricted policy sidecar: `src/pharmacy/dispensing-policy.ts`, with `tests/pharmacy-dispensing-policy.test.mjs`.
- Local isolated files copied from GitHub branch into `/data/pos/agent11-qa-20261111`. Command:
```bash
node --experimental-transform-types --test \
  tests/hms-medicine-import.test.mjs \
  tests/hms-import-reconcile.test.mjs \
  tests/pharmacy-fefo-allocation.test.mjs \
  tests/pharmacy-dispensing-policy.test.mjs \
  tests/pharmacy-migration-namespace.test.mjs
```
- **Current result 35/35 PASS; exit code 0; no database writes: 6 HMS import, 4 HMS catalog reconciliation, 16 FEFO/return including replay and physical inspection, 6 dispensing policy, 3 migration namespace tests.** No PG18 migration, app-route integration, RLS, browser, dispense, or production acceptance is claimed. Pure service planning alone cannot prevent negative stock: stable DB locks, idempotent transaction writes, and post-commit invariants remain mandatory.
- The `dispensing-policy` accepts ONLY trusted values derived from server-verified official registry/classification/operator authorization/prescription systems. Do **not** accept the same booleans from a client request. Full approval evidence and wiring are not yet present; production Pharmacy Mode stays OFF.
- Regulatory check (official DGHS FHIR v0.5.0, generated 2026-10-15): [DGDA Registered Drugs ValueSet](https://fhir.dghs.gov.bd/core/ValueSet-dgda-registered-drugs.html) records 39,196 reference concepts and recommends `$validate-code` / `$lookup` rather than bulk `$expand`; this is NOT the HMS count, not a bulk-import permission and not a live verification certificate. [DGDA policy index](https://dgda.portal.gov.bd/pages/policies/) links the [2024 model-pharmacy accreditation guideline](https://dgda.gov.bd/pages/policies/national-guideline-on-accreditation-of-model-pharmacy-and-model-medicine-shop-in-bangladesh-1f15f1-6922d91ddbfbab28ce048c5d).

## New batch ledger design for A00 review

See [G09/G18 PostgreSQL 18 Batch Ledger and Return Integration ADR](G09-G18-PG18-BATCH-LEDGER-INTEGRATION-ADR-20261111-BN.md). It explicitly maps main's `sql/027_tracked_partial_return_events.sql`, `sql/055_cogs_evidence_sidecar.sql`, `src/stock-repository.ts`, `src/retail/refund-repository.ts` and `src/order-delivery-repository.ts` to the proposed Pharmacy sidecar without writing a numbered migration. It covers immutable receipt unit cost, saleable/quarantined physical balances, cross-shop RLS, original-batch partial refund, idempotent event uniqueness, server approval policy, lock ordering and atomic stock/refund posting.

The `resolveOriginalBatchReturnEvent` pure planner now distinguishes an already committed event (replay the exact immutable allocation without applying new stock) from a fresh event; same-key different fingerprint fails. Any physical return missing authoritative inspection/receipt/restock approval is **QUARANTINE by default**; each original batch sale needs separate evidence. A sellable FEFO batch now requires explicit current `recalled===false` and `quarantined===false`, not missing/null flags. **Its return/replay semantics only become enforceable after A00 commits atomic PostgreSQL fencing.** Return replay now also checks the original requested pieces, even if an upstream caller accidentally supplies a reused fingerprint.

## HMS source catalog refresh contract

A second source-only import never silently overwrites an independently verified catalog entry. PostgreSQL import code uses `INSERT ... ON CONFLICT(source,source_key) DO NOTHING`, then selects **all approved fields** for the imported keys and calls `assertHmsReferenceSnapshot()`. Any missing key or changed HMS source data triggers a transaction rollback (`IMPORTED_COUNT_MISMATCH` / `HMS_REFERENCE_DRIFT_REQUIRES_REVIEW`). An approved separate versioned correction process is required for changed medicine metadata. This is source-level logic + pure-unit tests, **not a PostgreSQL-executed/production acceptance**.

## Migration: A00 action required BEFORE writing executable Pharmacy SQL

1. A00 to reconcile `main`, Dealer PR #14 (`056–058`) and planned `059` consent first, then reserve the next unused forward-only number (**`060` is a proposal, not a reservation**).
2. Copy and adapt the meaning of old `029_pharmacy_mode.sql` into a newly reviewed `sql/NNN_pharmacy_mode.sql`, register once in the manifest, retain `029_catalog_measured_units.sql` byte-for-byte. No historical SQL rewrite, silent rename, renumber, or dual 029.
3. Prove disposable PostgreSQL 18 migration replay (twice), checksum, full known ledger prefix, least-privilege app role, two-shop FORCE RLS, restore from representative backup, and no runtime global mutation of shared HMS catalog.
4. Explicit global `OZZYL_PHARMACY_ACTIVATION_ALLOWED=false` by default, backed by **server** policy, not just hidden UI. Shop opt-in only after operator + legal approval. Any existing PHARMACY shop must also fail safely when global activation is OFF.
5. No live schema or config write without production encrypted DB+media backup, independent restore and the current main release gates.

## P0 source corrections required in candidate BEFORE integration

1. **Dispensing certification bypass:** `medicineInput.prescriptionRequired` defaults true, but owner can submit `false` and `assertPharmacySale` then permits a sale. This is **not** official OTC evidence. Remove the user-writable route to sell prescription/restricted medicines by toggling false. Require an independently approved OTC registry/classification evidence or licensed prescription-verification workflow; otherwise deny dispensing in server checkout regardless of UI.
2. **Partial return/replay:** `reversePharmacyBatchSale` replays the *full original invoice* `SALE` quantities and has no partial-return-event dimension. Existing main supports tracked partial return events; old candidate only hooks ordinary full paid refund/void. Introduce per-sale movement `reverses_movement_id`, per-event idempotency, cumulative returned pieces ≤ sold pieces, and original batch matching. Do not call old full reversal for partial events. Block unsupported tracked/credit/delivery/partial orders until supported.
3. **Expired and damaged returns:** returning stock to an expired/recalled/damaged original batch must NOT make it sellable. Distinguish physical/quarantined vs saleable units, prohibit expired FEFO, preserve audit; no forced alternate-batch returns.
4. **Receiving cost provenance:** multiple receipts of the same `batch_number+expires_on` can have different costs, but old batch row stores one `purchase_price_minor`. Record immutable receipt-level cost/quantity provenance for G06; never fabricate missing historical costs, respect `UNKNOWN`.
5. **FEFO lock and quantity:** select unexpired eligible batches in `expires_on,id` order, stable lock order across multi-product carts; debit canonical available stock and original batch movements in the **same** invoice/delivery transaction. Fail entirely on shortfall, revocation or concurrent receipt/sale; never negative stock. Do not treat reserved as delivered.
6. **Regulatory proof:** `source_verified=false` for HMS/MedEx; do not mislabel as DGDA verified. Verify registration by official lookup/$validate-code with evidence and explicit access authority. MedEx OFF without documented automated-use/retention/redistribution permission.
7. **Wholesale license/dispensing operation:** pharmacy/shop licensing, authorized dispenser, OTC/restricted classifications and local rules require a separately approved checklist; software alone must not imply accreditation.

## Non-PHI HMS source count and import acceptance

Owner-approved HMS **master-only** export:
```sql
SELECT d.id, d.brand_name, d.form, d.strength, d.price, d.pack_size,
       g.name AS generic_name, c.name AS company_name
FROM master_drugs d
LEFT JOIN master_generics g ON g.id = d.generic_id
LEFT JOIN master_companies c ON c.id = d.company_id
ORDER BY d.id;
```
Measure `SELECT count(*) FROM master_drugs` and distinct `d.id` independently at the **HMS source**; record timestamp and source/export SHA-256 outside Git. No clinical, patient or prescription data. `22k` is unverified; do not report it as actual.

After approved export, first execute:
```bash
node scripts/import-hms-medicines.mjs /private/hms-medicines.ndjson --dry-run
```
Require no rejects/conflicting IDs and exact source count. Record the dry-run output `exportSha256` and independent source/export hash authorization. Only after A00 schema, local restored PG18 QA, explicit authority for that exact export:
```bash
OZZYL_HMS_MEDICINE_IMPORT_APPROVED=yes DATABASE_OWNER_URL='<private>' \
node scripts/import-hms-medicines.mjs /private/hms-medicines.ndjson --apply --expect-source-rows=<independently-measured-count> --approved-export-sha256=<dry-run-output-exportSha256>
```
Never commit export or DB keys. `--apply` validates the entire file and count before it opens DB; transaction rolls back on any error; check imported keyed count and re-run idempotency in disposable DB. Actual HMS source count **unknown** in this audit.

## Acceptance gates (none claimed passed yet)

- PostgreSQL 18 isolated disposable install, full migration replay twice, restored-image run, restricted app role, two-shop RLS.
- Stock FEFO: multi-batch, expiry today/yesterday/tomorrow, timezone, purchase receiving replay, concurrent sale/sale and sale/receiving, zero/negative, reserved stock, 1/partial/whole-unit conversion.
- Checkout: normal Retail regression, Pharmacy unknown/free text/MedEx unresolved, prescription-required/unknown OTC rejection, invoices/void/refund, tracked delivery, partial return+refund, unchanged immutable posted invoice.
- HMS export count/source hash, dry-run rejection, idempotent apply twice, verified imported count; no PHI logs/data. Manual and browser desktop/390px/320px QA for owner receiving/cashier fail-closed.
- External approvals: documented MedEx permission, DGDA registry credential or formally unavailable state, dispensing authorization and legal compliance, supervised production backup/restore.

## Official regulatory references (not an integration certificate)

- DGHS Bangladesh Core FHIR IG v0.5.0, DGDA Registered Drugs ValueSet: `https://fhir.dghs.gov.bd/core/ValueSet-dgda-registered-drugs.html`, published 2026-10-15. It states 39,196 terminology concepts and `$lookup`/`$validate-code`; not a count of HMS records or a working Ozzyl credential.
- DGDA National Guideline on Accreditation of Model Pharmacy and Model Medicine Shop, Doc NRA-RS-G-004 (2024): `https://dgda.gov.bd/sites/default/files/files/dgda.portal.gov.bd/policies/538854fb_87f2_4ecd_97a3_22f1f67a6721/2024-11-28-10-09-f124b507dc7aa84fed18c304ade5c3c3.pdf`. Applicable pharmacy/medicine-shop licensing, dispenser and accreditation evidence remains operator-specific and unverified.

**A00 decision requested:** allocate a conflict-free NNN, resolve 056–059 integration, authorize reviewed migration and per-shop activation/OTC evidence contract; delegate code rescue only into latest-main task branch; keep production OFF until all gates actually pass.
