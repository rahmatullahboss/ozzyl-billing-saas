# HR-01 / A00 employee master API (owner-only)

- Base: origin/main b17ea532
- Scope: owner-only HR employee list/create/patch routes + PG18 QA. No payroll/attendance/posting.
- Files: src/hr/employee-routes.ts, src/hr/employee-repository.ts (active-check fix), src/app.ts, scripts/hr-employee-api-pg18-qa.mjs
- QA (pcare, disposable PG18 docker):
  - `npx tsx scripts/hr-employee-api-pg18-qa.mjs` => PASS (MIGRATION_PASS applied 290, HR_EMPLOYEE_API_PG18_PASS)
  - `npx tsx scripts/hr-employee-pg18-qa.mjs` (repo QA) => PASS
  - `npx tsx --test tests/hr-employee-schema.test.ts` => 8/8 PASS
- Notes: auth enforced (401 no-auth, 403 cross-shop/non-owner). No UI. Migration 304 not applied to prod.
