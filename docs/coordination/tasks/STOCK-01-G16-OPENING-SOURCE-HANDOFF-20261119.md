# STOCK-01 — Isolated G16 canonical opening provenance handoff (2026-11-19)

**Base:** `df71da64731c4aedb6f141a8087d70da9de07ca6` (A00 G16 combined HOLD / PR #110).
**Branch:** `task/stock-01-canonical-g16-20261119`.
**Working tree:** `/data/pos/ozzyl-stock-01-canonical-20261119`.
**Owner:** STOCK-01; A00 owns integration and numbered migrations. **Not release-certified.**

## Original authority and scope

- The only global stock balance remains `catalog_products.stock_on_hand`; the original movement writer/ledger remains `stock_movements`. This branch does not implement another stock writer.
- `g16StageCutoverTx` remains **SHADOW-only**. It now requires append-only, second-operator-certified, per-SKU/per-location physical evidence and independently derived SHA256 ledger watermark. A stale original source, missing location, altered balance, revoked witness, unknown original reservation, or wrong evidence hash fails closed. It **never creates `location_stock` or flips ACTIVE**.
- Counts and witness records use two dedicated append-only, FORCE-RLS tables in `sql/candidates/g16_opening_certification_UNNUMBERED.sql`. The candidate is deliberately **not** in `migration-manifest.ts`.
- `g16_assert_opening_participant` is a narrow SECURITY DEFINER, locking the CURRENT membership/branch grant at certification under original tenant context, rather than giving inventory actors UPDATE on permission tables. A00 must independently audit its SQL role owner, RLS and permissions.
- `line_location_reservations` must already prove each original outstanding invoice-line source. The client `originalSourceVerified` boolean is insufficient.
- Physical photo/evidence hashes are operator-supplied attestations; the application cannot establish that a real-world count occurred without independent operator review.

## Proposed API (only when the existing G16 route flag is ON)

- `POST /api/shops/:shopId/inventory-cutover/opening-counts`: OWNER + idempotency-key; productId, locationId, countedBase, photoEvidenceDigest.
- `POST /api/shops/:shopId/inventory-cutover/opening-counts/:countId/witness`: distinct authorized active operator, countedBase, evidenceDigest, idempotency-key.
- `POST /api/shops/:shopId/inventory-cutover/opening-proof`: owner preview that computes authoritative `sourceEventWatermark` and `physicalCountEvidenceDigest`. Input is the existing full `G16CutoverEvidence` contract; arbitrary nonempty placeholder hashes may be used for preview only.
- Existing `POST /inventory-cutover/shadow` accepts only a full matching certified proof, never activates stock location writers.

## Ownership boundaries / integration dependencies

**STOCK-P0/STOCK-02:** Original `src/retail/purchase-routes.ts`, `src/order-delivery-repository.ts`, G16 GRN and tracked reservation adapters, and the shared location migration candidate are currently owned by the dirty, active `/data/pos/ozzyl-stock-p0-location-lifecycle-20261119` worktree. Integrate their resulting reviewed original-source linkage, purchase receipt/partial GRN idempotency, and line-location reservation provenance **sequentially**. This branch intentionally did not edit that worktree or those files.

**FIN-P0:** Original Finance/shift/payout source responsibility is separately owned. Do not merge or alter its shared schema in this branch.

**SERIAL-P0:** Exact physical serial/IMEI/pack and GRN provenance is separately owned; no assumption that a count certifies sealed-pack membership.

**A00:** Reconcile exact file diff and migration namespace with all three owners, then assign an additive unnumbered SQL migration only after PG18 privilege, function and rollback review. Do not apply migrations, activate feature flags, merge main, or deploy from this branch.

## Evidence and blockers

- Focused unit + existing G16 source contract: `node --import tsx --test tests/g16-branch-warehouse-contract.test.ts tests/g16-opening-certification.test.ts`. **37/37 PASS** on isolated branch (9 new). Includes correct original source digest, missing witness, stale canonical quantity, tampered movement, revoked witness and owner, changed location kind, unproven reserved source, missing location.
- Bundling: `./node_modules/.bin/esbuild src/branch/g16-routes.ts --bundle --platform=node --target=node22 --format=esm --packages=external --outfile=/tmp/g16-stock01-routes-check.mjs`: PASS.
- Full `npm run typecheck`: TIMEOUT at 120s; focused TypeScript command fails on existing Fastify cookie module augmentation (also pre-existing locationInput inference), not a passing TypeScript gate.
- Disposable PG18 container startup did not complete (Docker command timed out, and the temporary container was absent afterward). Real PG18 DDL/RLS/grant/actor race/HTTP remain **UNVERIFIED**.
- A00 must certify original GRN/partial receiving, concurrent reservation protection, global-vs-location-plus-transit conservation, cross-shop RLS, permission revocation at commit, Fastify HTTP, and full affected source regression after owner interface integration. **NO-GO** until all are proven.

**Release state:** Candidate implementation only. `G16_RUNTIME_ENABLED` remains OFF; no production migration or activation requested.
