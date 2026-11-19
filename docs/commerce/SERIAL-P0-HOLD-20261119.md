# SERIAL-P0 — persisted exact physical pack custody (release HOLD)

Source baseline: `57430dc41c4efe8afe1d0869d999433ce9e2c6f3`. This review
candidate continues existing PR #111's pure planner and original POS-ELEC-05
serial/IMEI custody; neither is replaced.

## Implemented in isolated source branch
- Unnumbered/unregistered additive PostgreSQL candidate
  `sql/candidates/serial_p0_physical_membership_UNNUMBERED.sql`:
  exact Carton/Box/Piece-to-original-electronics-serial membership,
  original GRN, product, tenant, location, optional batch and expiry,
  append-only pack events, immutable source guard, sealed sale guard,
  RLS/least-privilege review candidate, and deferred capacity validation.
- Original GRN `purchase-routes.ts` receives explicit (never invented)
  membership and passes the original receipt line/serial IDs in the same
  transaction to `capturePhysicalSerialPackReceiptTx`.
- Original MUS-03 physical-pack operations endpoint accepts
  `OPEN_CARTON`, `OPEN_BOX`, `REPACK_BOX`, `REPACK_CARTON` and routes
  to `executePersistedSerialPackOperationTx` with exact member IDs,
  CAS, immutable event and idempotency. It makes no stock movement.
- Original Electronics serial allocation and AVAILABLE serial picker exclude
  still-sealed members when approved metadata schema is installed.
- Historical original serial identity, invoice, warranty, stock movements
  and protected G16 safety fences remain authoritative.

## Observed QA (2026-11-19)
- `npm run typecheck` PASS.
- `npm run build:api` PASS.
- `git diff --check` PASS.
- `tsx --test tests/serial-physical-pack-persistence.test.ts` 4/4 PASS,
  **in-memory adapter tests only**.
- `tsx --test tests/serial-physical-pack-plan.test.ts
  tests/mus03-transaction-adapters.test.ts
  tests/electronics-serial-domain.test.ts` 29/29 PASS.
- Disposable PostgreSQL 18.6: all canonical 001–101 manifest source
  migrations, G16 location candidate, G16 original invoice candidate,
  G16 original GRN candidate and SERIAL-P0 UNNUMBERED SQL applied
  successfully. This is disposable DB syntax/privilege-path evidence,
  **not** final MIG-P0/A00 migration lineage approval.
- Disposable PostgreSQL transaction fixture:
  exact two-serial Carton/Box membership, sealed sale denial,
  OPEN_CARTON, OPEN_BOX, REPACK_BOX, zero global stock delta,
  rollback and app-role wrong-tenant RLS PASS.
- Original PG18 adapter test `tests/serial-physical-pack-persistence-pg18.qa.ts`:
  genuine canonical accepted GRN stock+3 serials+exact pack membership COMMIT
  PASS. Subsequent G16 ACTIVE physical operation stops as designed at
  `PACK_G16_LOCATION_WRITER_REQUIRED`. **Full PG18/Fastify acceptance RED.**

## Required before any release
1. STOCK-P0/A00 certify a location-scoped *original* G16 movement authority
   for exact per-serial open/repack; no ad-hoc G16 mode flip, synthetic transfer,
   pack quantity ledger, or second stock writer.
2. Integrate original source-location protected serial reservation/sale,
   partial handover, cancellation, partial/full physical return, warranty and
   supplier return/branch transfer/return-to-origin; independently certify
   concurrency, replay, rollback and exact quantities after every operation.
3. Run authenticated Fastify PG18 six-actor/lifecycle acceptance through actual
   owner/cashier/session/branch grants; current unit and SQL-only checks are
   **not** substitutes. Exercise sale, partial delivery, refund, warranty,
   transfer and reverse custody end-to-end.
4. MIG-P0 and A00 approve exact migration lineage/role grants, the SQL
   source hashes and independent populated PG18 rehearsal. Until then SQL
   stays UNNUMBERED and UNREGISTERED and
   `OZZYL_SERIAL_PACK_PERSISTENCE_ENABLED` remains default-OFF.
5. Keep the original `PACK_SERIAL_UNIT_MAPPING_REQUIRED` and
   `PACK_G16_LOCATION_WRITER_REQUIRED` fences in force on every uncertified
   path. No retroactive inferred pack membership, production SQL, deployment
   or main merge.

This branch is **WIP/HOLD**, not a completion or release claim.
