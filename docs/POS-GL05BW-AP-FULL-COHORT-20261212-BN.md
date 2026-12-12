# GL-05BW — Supplier AP full bounded cohort aggregate (read-only)

**Date:** 2026-12-12. **Scope:** extend existing GL05BT 100-row source integrity to up to **10,000 recorded Purchase Receipts AND 10,000 Payables** per shop without returning source identities, scanning two complete bounded indexed cohorts in a single PostgreSQL `REPEATABLE READ READ ONLY` transaction.

## Problem fixed

Previously the Owner's Source Integrity button reported `SOURCE_SCAN_OVERFLOW` if a shop had >100 Receipt or Payable rows. This was fail-safe but prevented routine larger shops from receiving complete diagnostic source coverage.

## Implementation

- `src/retail/gl-supplier-ap-source-aggregate.ts`: One SQL statement with MATERIALIZED bounded `LIMIT 10001` Receipt and Payable source CTEs (each explicitly shop-scoped). A Receipt LEFT JOIN checks missing Payable and exact stored `total_minor` vs Payable `original_amount_minor`. The reverse Payable LEFT JOIN independently detects unlinked Payables. Aggregate returns only 5 count strings; no receipt UUID, patient, supplier, payment details, or bank reference.
- `projectSupplierApSourceAggregate`: checks canonical bounded integer strings, min/max, cross-census conservation and JSON shape. Returns `NO_RECORDED_AP_SOURCE` when empty; `RECORDED_SOURCE_CONFLICT` for missing, unlinked, or amount mismatches; `RECORDED_SOURCE_LINKS_MATCH` only when recorded sources are clean. This last status **never** certifies GL posting or external bank payment.
- **Overflow fail closed**: If either cohort contains 10,001+ rows, full scan is incomplete; all exact result counts are NULL and status is `SOURCE_SCAN_OVERFLOW`. Database statement remains bounded by a 7-second statement timeout. No silent partial totals.
- Existing Owner-only GET route continues same URL, signed Owner authorization, active subscription, scoped repeatable-read read-only transaction, no-store cache headers and strict rate limiting. The client now rejects old/invalid 100-row response versions and requires `scanLimit:10000`.
- Older GL05BT pure projector retained solely for regression and source comparison; the production route now uses the bounded SQL aggregate.
- Every response `financialPostingStatus:'NO_GO'`, `canPostJournal:false`, bank/mapping/journal attestation false. No DB migration, approval/financial grant, cash posting or source mutation.

## Verified QA

- New aggregate/old projector **13/13 unit tests PASS**, including cohort 9,999, exact 10,000, 10,001 overflow, contradictory or missing counts and strict shop binding.
- Full Fiscal mobile Chromium **12/12 PASS**, including Owner-only source-integrity UI and two-shop isolation.
- `npm run typecheck` PASS.
- New exact SQL executed against live Production PostgreSQL in **READ ONLY REPEATABLE READ** transaction with isolated shop filter; returned `NO_RECORDED_AP_SOURCE`, `scanComplete:true`, `canPostJournal:false`. No database mutations.
- Full Web/API build and isolated pinned-release verification required before deployment.
- **Financial go-live remains NO_GO** until genuine receipts/payables, independent account mapping approval, journal/audit source reconciliation and externally verified bank/cash settlement become available.

## Production safety

A Main merge does not deploy this script. Source-pin an app-only image from the currently live `GL05BU` parent, preserve all existing runtime configuration and schema 299, verify fresh paired backup/restore marker and rollback, and independently read back the exact new image and authenticated API. Never deploy unrelated new Main migrations or pharmacy approval changes as part of this milestone.
