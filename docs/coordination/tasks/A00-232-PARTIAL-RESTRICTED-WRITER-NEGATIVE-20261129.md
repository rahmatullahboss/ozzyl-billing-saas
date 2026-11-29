# A00 — PG18 partial-return direct writer denial and rollback
Date: 2026-11-29. Branch `task/a00-billing-pg232-deferred-partial-commit-20261129`. Main baseline `47e46ae36ae34daa379b157ca9d73997ff78ff21`. No application/SQL/manifest/production changes.

## Focused original authenticated test
A00 extended `scripts/agent-a-sealed-sales-pg18-qa.ts` under the existing **original exact repeated partial sealed+loose lifecycle**. The test creates the exact original invoice/line, then deliberately inserts an `invoice_order_partial_returns` row and a serial-tracked `invoice_order_partial_return_lines` row inside a single synthetic administrative PostgreSQL 18 transaction **without the approved G16 partial financial/serial writer**, with `SET CONSTRAINTS ALL DEFERRED`. It submits **no** corresponding serial RETURNED/RESTOCKED evidence.

The test-first expectation `23514 / SERIAL_PARTIAL_EXACT_EVIDENCE_REQUIRED` did **not** match actual result, and original QA exited 1, because another protective guard runs first:

- Actual SQLSTATE: `42501`.
- Actual error: `G16_PARTIAL_RETURN_WRITER_REQUIRED`.
- Origin: `g16_partial_return_line_guard()`, prior to deferred trigger evaluation.

This is not a reproduced production defect: direct unapproved writer was rejected earlier. The test oracle was corrected to assert the actual restricted-writer denial, **without granting authority, disabling triggers, bypassing identity or changing runtime/SQL**. The test also checks unchanged `invoice_order_partial_returns`, line rows, refund, invoice payment, serial, stock, COGS, location events and idempotency counts plus physical stock facts after rejection.

## Actual verification
```sh
NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs serial-partial
```
Exit **0**, ~34.513s. Verified receipts:
- `A00_G16_232_AUTHENTICATED_EXACT_SERIAL_PARTIAL_PASS` — 14 original authenticated cases
- `A00_G16_232_ORIGINAL_EXACT_SERIAL_PARTIAL_REPEATED_REFUND_PASS`
- `A3_232_SERIAL_PARTIAL_ORIGINAL_AUTHENTICATED_PASS`
- `AGENT6_G16_230_DISPOSABLE_CLEANUP PASS`

## Admission boundary
The test proves **direct PostgreSQL non-authorized partial writer fail-closed** and unchanged original audit/finance/stock/COGS/serial state. It **does not** prove a privileged approved-writer same-XID deferred count/actor/serial corruption path; the earlier guard prevents this non-authorized fixture from reaching the deferred constraint. A2 independent full SQL admission and A6 release certification remain HOLD. No deployment, no live data writes, no altered migration receipts.
