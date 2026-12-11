# A02 Supplier Statement Contract (ERP-PROC-01 / ERP-ARAP-01)

- Date: 2026-12-11
- Agent: A02 (Procurement/AP-AR)
- Base: `origin/main` @ `3c10b793` (`feat(ap): add by-supplier AP aging grouping`)
- Branch: `task/a02-supplier-statement-122839`
- Worktree: `/tmp/opencode/a02-proc-122839`

## Scope (bounded, read-only / pure-contract)

Implemented a pure supplier-statement builder/contract for AP review. It combines payable charge rows, supplier payment rows, and return-allocation AP-offset rows into deterministic chronological statement lines with a running due balance.

No GL posting. No stock mutation. No DB writes. No shared route changes. No schema/migration changes.

## Files changed

- `src/retail/supplier-statement-contract.ts` (new) — pure contract/builder.
- `tests/supplier-statement-contract.test.ts` (new) — tsx/node test coverage.
- `docs/erp-evidence/ERP-PROC-01/A02-supplier-statement-contract-20261211.md` (this evidence).

## Contract behavior (implemented)

- Input: `supplierId`, optional `asOfDate` (metadata/guard), optional `openingDueMinor`, and row arrays: `payables` (charge), `payments` (credit), `allocations` (AP offset credit).
- Validates IDs, ISO `YYYY-MM-DD` dates, non-negative integer minor units, positive line amounts.
- Rejects rows dated after `asOfDate` (fail-closed guard).
- Rejects duplicate payable IDs and duplicate payment/allocation source IDs.
- When payable rows are supplied, rejects payment/allocation rows referencing unknown payables.
- Sorts deterministically: `eventDate ASC`, then kind precedence (`PAYABLE_CHARGE`, `AP_OFFSET`, `SUPPLIER_PAYMENT`), then `sourceId`, then `payableId`.
- Computes running due (`opening + debits - credits`) and fails closed on negative/invalid running balance (over-settlement signal).
- Output totals: charge/payment/AP-offset/closing due + sequenced statement lines. No bank-settlement verification claim.

## Local QA (targeted)

Command (worktree, existing node_modules symlink):

```bash
node --experimental-strip-types --test tests/ap-aging-contract.test.ts tests/ap-aging-group.test.ts tests/supplier-statement-contract.test.ts
```

Result: **PASS** — `11 tests, 11 pass, 0 fail` (includes existing AP aging contract/group tests + 7 new supplier-statement tests).

Note: `node --import tsx` was not available in this environment (`tsx` package not present under the symlinked node_modules); used Node 22 built-in strip-types runner for the same TS tests.

## Not done / next

- No repository/route wiring for supplier statement endpoint (kept isolated to avoid shared route conflict with in-flight A02/AP work).
- No PG18 QA script for this contract (pure function only; DB-backed statement read model can be a follow-up slice).
- No due-date/credit-term logic (ERP plan notes ageing by due dates as a later ERP-ARAP-01 step; current system due-date mode remains receipt-age/unknown where applicable).
- No refund-receipt lines included (prompt slice scoped to payable/payment/return allocation rows); can be added as a separate labeled kind without claiming bank settlement.
