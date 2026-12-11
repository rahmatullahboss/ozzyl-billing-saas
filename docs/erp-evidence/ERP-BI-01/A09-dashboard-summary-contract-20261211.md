# ERP-BI-01 / A09 — Dashboard summary contract (read-only)

- Date: 2026-12-11
- Agent: A09 (BI/Reporting)
- Branch: `task/a09-bi-dashboard-summary-20261211`
- Base: `origin/main` @ `3c10b793` (`feat(ap): add by-supplier AP aging grouping`)
- Scope: bounded BI read-model contract slice only (no ledger mutation, no route wiring, no UI)

## What was implemented

New isolated pure contract module defining a typed read-only BI dashboard summary shape for shop-scoped totals (`sales/cash/apDue/arDue`) with explicit unknown flags.

- `buildBiDashboardSummary(input)` (pure builder): normalizes/validates input and fails closed.
- `validateBiDashboardSummary(value)` (pure validator): rejects inconsistent/forged summary shapes.
- Fail-closed rules covered:
  - money values must be integer minor units (string/safe integer number accepted by builder; non-integer/NaN/Infinity/decimal/garbage rejected).
  - unknown values must be explicit `null` and flagged unknown; unknown represented as zero (`0`, `"0"`, `"-0"`, `"00"`, numeric zero) is rejected (`UNKNOWN_REPRESENTED_AS_ZERO_*`).
  - unknown/non-ready summaries are marked `ready:false` with blocker codes; no unknown is fabricated as zero.

## Files changed (new only)

- `src/bi/dashboard-summary-contract.ts`
- `tests/bi-dashboard-summary-contract.test.ts`
- `docs/erp-evidence/ERP-BI-01/A09-dashboard-summary-contract-20261211.md`

## Commands / QA

Run in worktree `/tmp/opencode/a09-bi-dash` (node_modules symlinked to existing `/data/pos/ozzyl-billing-saas/node_modules`; no install).

```bash
npx tsx --test tests/bi-dashboard-summary-contract.test.ts
```

Result: **PASS** (7 tests, 0 fail).

## Not touched / constraints

- No changes to `src/app.ts`, migration manifest, tracker, or existing API routes.
- No DB, no ledger/journal mutation, no GL posting, no prod deploy.
- No destructive commands; no `/data/pos/ozzyl-billing-stock-main-final`; no hosted CI.

## Blockers / gaps

- This is contract-only (types + pure builder/validator). It is **not** wired to any API/read endpoint or dashboard UI.
- No canonical BI metric dictionary file exists on `origin/main` (`shared/bi-metric-dictionary.ts` / test absent); this slice defines a local summary contract but does not claim a full metric dictionary.
- Real dashboard totals require A01/A02/A08 canonical read sources and A09 metric-dictionary alignment before any endpoint can expose this shape as live data.

## Next (small, unblocked)

- A00/A09: align this shape with the planned BI metric dictionary (date semantics, shop/branch scope, exact monetary basis, unknowns) when that contract lands.
- Add a read-only API assembler that maps verified canonical sources into this contract (separate slice; must keep unknown-as-null semantics and not mutate ledger).
