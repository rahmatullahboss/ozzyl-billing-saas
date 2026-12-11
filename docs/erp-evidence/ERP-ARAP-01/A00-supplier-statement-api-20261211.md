# ERP-ARAP-01 / A00 supplier statement API (read-only)

- Base: `origin/main` 4d6cde69 (worktree `/tmp/opencode/a00-statement`)
- Scope: read-only supplier AP statement repository + owner endpoint (no posting, no stock mutation, no UI)
- Files: `src/retail/supplier-statement-repository.ts`, `src/retail/purchase-routes.ts` (`GET /api/shops/:shopId/suppliers/:supplierId/statement`), `scripts/supplier-statement-api-pg18-qa.mjs`, `docs/POS-MASTER-TRACKER-BN.md`
- QA (pcare, disposable PG18 docker):
  - `npx tsx scripts/supplier-statement-api-pg18-qa.mjs` => PASS (`MIGRATION_PASS` applied 289, `SUPPLIER_STATEMENT_API_PG18_PASS {"lines":2,"closing":7000}`)
  - `node --experimental-strip-types --test tests/supplier-statement-contract.test.ts` => PASS
- Notes: uses existing `buildSupplierStatement` contract; payments use `recorded_at`; allocations use `created_at`; asOfDate filter Asia/Dhaka date; fail-closed auth (401 no-auth, owner-only).
- Blockers: no UI/terms/credit-note workflow; finance posting NO_GO unchanged.
