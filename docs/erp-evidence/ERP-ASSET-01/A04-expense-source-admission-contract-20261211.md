# ERP-ASSET-01 / Expense source admission (A04) — read-only contract

- Agent: A00 direct (docs-only; no posting engine, no schema change)
- Base: `280d1587` (`origin/main`)
- Scope: bridge contract from existing expense subledger to future A01-owned GL posting admission. No journal mutation.

## Existing anchors (verified)
- Expense operational: `sql/010_expense_management.sql`, `shared/expense-contract.ts`, `src/expense-routes.ts`, `src/expense-repository.ts`.
- Opening/GL read-only controls: `src/retail/gl-chart-routes.ts`, `src/retail/gl-journal-proposal.ts`, GL SQL 252-276/287/299 restricted posting pattern.
- Reconciliation read use: `src/retail/g13-reconciliation-routes.ts` reads expense payments as evidence only.

## Genuine gaps
- No fixed-asset register/depreciation/disposal model.
- No ERP budget control model (G11 campaign budget is unrelated domain).
- No expense->GL source kind/posting engine/mapping slots.
- No purchase/AP->GL posting bridge; opening import/post remains blocked by design.

## Proposed expense source-admission contract (future, A01-owned posting)
- Source kinds (candidate): `EXPENSE_RECORDED`, `EXPENSE_PAYMENT_RECORDED`, `EXPENSE_VOIDED` (reversal only).
- Source identity: `shop_id + source_kind + source_id + source_digest` deterministic; immutable audit row.
- Preconditions: owner-approved CoA mapping slots for expense/clearing/cash/bank; period open; active subscription/permission; idempotent replay same digest; conflict on different digest.
- Amounts: integer minor units only; incurred != paid; partial payments post only payment legs.
- Voids/corrections: metadata-only correction no GL unless financial fields changed; void creates reversal event, never mutate historical journal.
- No app EXECUTE bypass; A01 owns final journal engine/migration.

## Dependencies
- A01: mapping slots, source_kind registry, restricted posting engine.
- A00: migration number/manifest/shared file coordination.
- A09: read-only budget-vs-actual consumes only canonical posted/operational contracts.

## Next safe slice
- ERP-EXPENSE-GL-CONTRACT-1: docs + tests for source digest/replay/conflict rules using existing expense rows (no SQL, no posting).
