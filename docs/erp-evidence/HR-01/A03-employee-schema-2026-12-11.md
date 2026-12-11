# A03 HR-01 Evidence — Employee Master Schema (2026-12-11)

## Agent / Slice
- Agent: A03 (HR/Payroll)
- Slice: HR-01 employee master contract/schema foundation (isolated, no GL posting, no payroll payment execution)
- Branch: `a03/hr-employee-schema`
- Base: `origin/main` @ `3c10b7935281577dba14c870a50a65c1ea3f588f` (feat(ap): add by-supplier AP aging grouping)

## Scope / Boundaries
- Implemented one bounded HR foundation slice only: employee master contract/schema validation module.
- New files only; no existing module edits.
- Did NOT touch: `src/app.ts`, migration manifest, shared tracker, existing modules, GL/journal writers, payroll execution/payment flows.
- No prod deploy, no destructive commands, no package install, no hosted CI.

## Files Changed
- `src/hr/employee-schema.ts` (new)
- `tests/hr-employee-schema.test.ts` (new)
- `docs/erp-evidence/HR-01/A03-employee-schema-2026-12-11.md` (new, this handoff)

## Contract Summary
- `hrEmployeeCreateInputSchema` / `parseHrEmployeeCreateInput`: strict create input.
- `hrEmployeeUpdateInputSchema` / `parseHrEmployeeUpdateInput`: strict partial update; requires at least one field; allows explicit null for `userId`/`baseSalaryMinor`.
- `hrEmployeeMasterRecordSchema` / `parseHrEmployeeMasterRecord`: strict master record shape.
- Fields covered: `id`, `shopId`, optional `userId`, `name`, `phone`, `roleTitle`, `department`, `joinDate`, `status` (`active`|`inactive`), optional `baseSalaryMinor`.
- Validation: UUID ids, trimmed non-empty text bounds, phone pattern/length check, ISO calendar-date validation for `joinDate`, strict enum status, integer minor salary (`int`, safe, `>=0`, capped), no unknown keys (`strictObject`), no fabricated defaults.

## Commands / QA
Working dir: `/tmp/opencode/a03-hr-emp` (isolated worktree)

1. `ln -sfn /data/pos/pos-gl05be-qa-20261209/node_modules node_modules && npx --no-install tsx --test tests/hr-employee-schema.test.ts`
   - Result: PASS
   - Summary: `tests 8 / pass 8 / fail 0 / skipped 0` (duration ~537ms)
   - Note: temporary symlink used only to resolve local deps for QA; removed before commit.

## Pass / Fail
- Targeted local QA: PASS (8/8).

## Blockers
- No code blocker for this slice.
- HR-01 remains a larger workstream (employee persistence/API/UI, attendance/roster, payroll, commissions) not implemented here by design.
- A00 coordination needed before any shared-file integration (tracker/migration/app wiring) in future slices.

## Next Action
- A00 review/integrate this schema foundation when HR-01 implementation wave starts.
- Next bounded HR slice (after A00 claim): add shop-scoped HR employee persistence/migration + repository contract (new migration number allocated by A00) reusing this schema; then API/routes; keep GL posting/payment execution out of scope until A01 contract.
