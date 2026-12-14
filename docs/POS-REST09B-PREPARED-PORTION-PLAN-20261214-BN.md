# REST-09B — Bounded prepared-portion ingredient plan
**Date:** 2026-12-14 (Asia/Dhaka). **Branch:** `task/rest09b-consumption-evidence-20261214`. **Base:** Main `25b5c541`.

## Implemented
- Pure, non-posting `planKotPreparedPortions` derives newly prepared portions from the immutable REST08 KOT ingredient envelope. The snapshot's complete state, root SHA-256, per-recipe digest, per-portion physical units and aggregate totals must agree; contradictory evidence fails closed.
- Caller-supplied **already prepared** portions are input to calculation, **not authoritative proof of prior posting**. The future restricted writer MUST fetch and lock the actual previously posted consumption records from the database; never trust this parameter in an HTTP body.
- Rejects duplicate/unknown ticket item identities, missing/invalid unit, changed recipe digest/quantity, empty or out-of-range portions, cumulative count greater than the original KOT, and inconsistent total cost-independent ingredient demand.
- Computes per-product base-unit demand with bounded integer `BigInt`. Result deliberately returns `canPost:false`, `stockPosted:false`, `cogsPosted:false`, no location or cost claim.

## Local isolated QA
- Node 22.23.2 with `--experimental-transform-types --test`; 8/8 targeted tests PASS.
- Harness used the exact branch source and real `src/restaurant-kot-ingredient-evidence.ts` + `shared/quantity-units.ts` copied locally. Only imports for `RestaurantTicketError` and unused `restaurantRecipeEnabled` were stubbed to keep the isolated test dependency-free.
- Tests: partial two-Recipe shared ingredient, previous portion overflow, duplicate/unknown items, fractional/zero/empty requests, incomplete/tampered envelope, inconsistently rehashed aggregate/component, wrong recipe digest, duplicate component and aggregate identities.
- NOT RUN: current-source full repo TypeScript, PostgreSQL18 migration/HTTP, browser/Android, Production smoke. Local shared checkout was on an unrelated branch 669 commits behind verified GitHub Main, so no valid exact-source integrated QA was available.

## Invariants and next integration
1. Decide genuine `Kitchen PREPARED` physical posting point and multi-round source identity.
2. A00/A02/A01 coordinate a unique forward migration and restricted PostgreSQL writer; lock KOT + shop/ticket + canonical G16 product/location + valuation source, persist an immutable idempotent consumption event in one transaction, require real source/amount/units and verify original cost.
3. Existing G16 immediate `SALE` writer is **not compatible** with Recipe KG/ML or distinct ingredient product IDs: never reuse it by fabricating invoice_line_id. Existing COGS sidecar for generic `OUT` marks cost unknown; cannot claim actual Food COGS without dedicated canonical source + GL lineage.
4. Physical cancellation after preparation consumes ingredients: classify retained COGS or wastage, never auto-restock raw ingredients on a customer refund. Any real safe physical recovery requires a separate authorized receipt/source/cost proof.
5. Prove concurrency, retry/replay, rollback on shortage, two-tenant RLS/role boundaries, exact original cost, invoice/refund/GL reconciliation in disposable PG18. Release original REST08 billing guard only after these exact-source tests, reviewed Main merge and protected deployment.

**Production:** REST09A read-only only. No recipe consumption writer, migration, checkout unlock, merchant activation or deployed stock/GL movement introduced by this slice.
