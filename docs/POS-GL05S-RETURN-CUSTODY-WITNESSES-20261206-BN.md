# GL-05S — Original Return Location, Pharmacy Batch & Serial Custody Witnesses

**Date:** 2026-12-06 (Asia/Dhaka). **Repository:** `rahmatullahboss/ozzyl-billing-saas`.
**Feature source SHA:** `e05011b923042a454825102760ff2fc062460482`.
**Branch:** `task/gl05s-return-location-batch-serial-proof-20261206`.

## Scope and invariants

Continue the existing Owner-only GL05Q/GL05R read-only Return/Partial Return original COGS review. Reuse the original SALE stock movement, `location_stock_events`, `pharmacy_batch_events`, `electronics_serial_events` and `electronics_serial_units`. Existing shop-scoped, subscription/Owner-authorized GET and REPEATABLE READ remain unchanged. No new HTTP mutation, new SQL migration, new database grant, approval gate, alternate ledger, automatic GL posting or history rewrite.

The new `src/retail/gl-return-custody-witness.ts` generates source-owned SQL witnesses, evaluated only for the shop/invoice inside the existing reader:

- **Location (G16 active):** Require original SALE and physical RETURN in the *same* recorded location with a shop/product/actor-scoped `location_stock_events` RETURN, matching physical quantity and unchanged reserved stock. A cross-branch restock without the complete transfer/custody chain **blocks**; it is not silently treated as verified.
- **Pharmacy batch:** When the returned product has `pharmacy_product_controls`, require its exact `pharmacy_original_sale_movement_id` and `pharmacy_original_batch_sale_event_id`, plus a matched physical `QUARANTINE_RETURN` lot event with the original SALE's batch ID, quantity and source movement. A product's current purchase/WAC cannot stand in for original lot provenance.
- **Serial:** When the returned product has serial units, require return-document-scoped `RETURNED` and `RESTOCKED` events with paired unit identities and counts equal to the physical RETURN quantity; release-only, duplicate, missing or unpaired events do not satisfy the proof.
- The existing reader exposes only the six required/proven counters (location, batch, serial) in Owner UI, not serial identifiers or customer/private details. Missing/malformed witness data and any required-but-unproven custody flag produce explicit `BLOCKED` results. A complete witness is **still only a COGS source candidate**, never a journal admission.

## Local QA

- Exact-source targeted tests `tests/gl05q-return-cogs-source.test.ts`: **12/12 PASS**, covering GL05Q/GL05R baseline and negative/missing/positive witness cases for location, original pharmacy batch, serial paired evidence and malformed witness.
- Exact feature-source `Dockerfile.pilot` Web+API build with immutable revision `e05011b923042a454825102760ff2fc062460482`: **PASS** including TypeScript, Vite frontend and esbuild API.
- `scripts/gl05s-return-custody-readonly-pg-qa.ts`: **4/4 PASS** for existing SQL reader statements on the installed PostgreSQL18 schema via `PREPARE` + `EXPLAIN`, inside read-only transactions using actual restricted `ozzyl_app` role and synthetic non-merchant UUIDs. This verifies syntax/schema/role access, **not** that merchant rows satisfy every witness.
- No production data write or financial journal post in the QA.

## Deliberate remaining gaps

Full tracked Return stays explicitly blocked by GL05R until its original SALE/restock link, location, serial/batch history and cash/refund policy are independently reconciled. Actual merchant custody acceptance, cross-branch transfers, damaged/non-stock disposal, partial refund-money matching, compensation, inventory asset closing reconciliation, source/receipt digest replay, immutable idempotent COGS reversal command and ordinary app posting admission remain **OPEN**. This release must **not** grant normal app financial EXECUTE.

## Verified Production release — December 6, 2026

- **Reviewed runtime source:** `e05011b923042a454825102760ff2fc062460482`; image `ozzyl-billing:gl05s-custody-e05011b9-20261206`. OCI revision equals the source SHA, and running `ozzyl-billing-app-1` independently inspected **healthy**.
- **Guarded release:** `GL05S_CUSTODY_IMAGE_DRY_RUN_PASS`, then `GL05S_CUSTODY_IMAGE_RELEASE_PASS`, then repeated dry-run `alreadyLive=true` and `productionChanged=false`.
- **Reused operations:** PostgreSQL container unchanged; schema checksum ledger **259/259** with no SQL274; 51 prior Compose config overlays retained (52 when released), backup/recovery readiness PASS; Storefront public-read parity and anonymous Owner accounting request **HTTP401 PASS**.
- **Source configuration:** `scripts/gl05s-custody-image-only-release.mjs`, `ops/releases/gl05s-custody-e05011b9.image.yml` and protected VPS overlay `/data/pos/ozzyl-gl05s-custody-e05011b9-release.yml`. Previous `ozzyl-billing:gl05r-coverage-e774c3cb-20261205` image remains rollback source.
- **Security/financial boundary:** Only the app image changed; no migrations, granting financial EXECUTE, activation settings, normal app GL posting, source audit mutation or authenticated merchant acceptance occurred. Passing custody predicates produce an **uncertified original cost candidate only**. Serial/batch/source counter validation is not an end-to-end posted accounting reversal.
