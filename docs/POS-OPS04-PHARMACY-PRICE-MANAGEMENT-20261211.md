# OPS-04 Pharmacy price management — implementation contract
2026-12-11 | A00 | task branch feat/ops04-pharmacy-price-management-20261211
Base: 14ede991c00e0a482a759de2cac56fe4884f3638.

## Reuse and scope
- Existing medicine_reference_catalog.mrp_minor is a reference, never a checkout price.
- Existing import-hms-medicines.mjs remains strict; no silent overwrites or source_verified reset.
- Existing pharmacy_batches, GRN, FEFO, original acquisition evidence, catalog selling units and immutable invoice lines are authoritative for stock/cost/sales.
- First slice: pure reference price preview with exact source/key/identity/pack match, integer poisha, duplicate rejection, deterministic digest, changed/new/unchanged/unknown/identity-drift classification. No DML.

## Required next slices
1. A00 assigns forward-only migration number and adds append-only reference price versions with source evidence, price basis/pack, effective date, approved by platform admin (not individual shop), exact preview digest and idempotency key. Atomic CAS re-read of every expected old row; reject stale/duplicate/revoked authority. Separate restricted runtime role, no generic app DML. New and changed identity separate review; no implied regulatory verification.
2. Extend existing purchase receipt and lot custody with explicit nullable legacy batch MRP in integer poisha and exact base selling unit/pack conversion. Never infer from master or acquisition cost. Owner-approved evidence correction append-only; old invoices untouched. Validate ceiling against exact physical allocation and selling unit in canonical checkout; mixed MRP lots split deterministically or require cashier selection, no silent repricing. Preserve FEFO, stock events, COGS and historical return amounts; legacy unknown MRP visible and handled explicitly.
3. Extend existing Pharmacy UI with batch MRP on GRN, batch list, price preview, price history and clear price basis. Shared React/Capacitor UI, no second native billing implementation. Local shop suggestions cannot publish global reference prices.
4. Price Update Center: restricted platform admin bulk CSV/Excel-derived CSV, bounded file/row validation, source licence and evidence, preview + approval + atomic publish + audit readback; no external scraping by default. Pharmacy purchase MRP mismatch creates a suggestion, never automatically publishes master price.
5. HMS synchronization: use explicitly authorized source export / versioned non-PHI feed with stable source IDs, checksums, last verified timestamp and retry/reconciliation; no patient data or unsupported live MedEx price claim.
6. Acceptance: stale digest, duplicate/concurrent publication, role revocation, cross-shop isolation, legacy batches, same SKU different batch MRP, pack conversion, expiry/FEFO, discounts, refunds, stock and GL history unchanged; targeted local PG18/API/Chromium and shared Android compatibility. No production migrations or writes until reviewed integrated source and targeted QA.

## Evidence
Preview source and tests committed on task branch. Not yet integrated, local QA pending, no database writes or release.
