# Agent 02 — Ordinary Refund Response Guard Handoff

**Date:** 2026-11-07 (Asia/Dhaka)  
**Base RC HEAD:** `816afcd` (`chore/lean-golive-rc-20261107`)  
**Worktree:** `/data/pos/ozzyl-billing-golive-a02-response-20261107`  
**Branch:** `feat/refund-ui-response-guard-a02-20261107`  
**Ownership:** Frontend refund dialog + focused browser fixture only. No backend/SQL edits, no merge, no push, no deployment.

## What changed

- Ordinary refund `POST /api/shops/:shopId/bills/:invoiceId/refund`: receiving HTTP 2xx no longer automatically means the UI reports success. It verifies response invoice ID, REFUNDED status, exact full-refund amount, method, reason/reference, valid event timestamp and `recordedOnly:true` / `externalReversalExecuted:false`.
- A missing/mismatched 2xx response remains an **unknown financial outcome**, keeps the original idempotency key and frozen submitted fields, and allows only retry with the exact same request. It does not initiate a second refund or silently claim provider reversal.
- URL path parameters are percent-encoded.
- Browser regression covers four mismatched 2xx responses and same-key double-click retry. Existing 4xx-correction fixture now reflects the changed reason sent by the operator.

## Executed QA (exact command, isolated worktree)

| Command | Result |
|---|---|
| `npm ci --prefer-offline --no-audit --no-fund` | PASS, 258 packages |
| `npm run typecheck` | PASS, zero TS errors |
| `npm run build` | PASS, Vite + API bundle; nonblocking existing >500kB client chunk warning |
| `node node_modules/@playwright/test/cli.js test --config browser-tests/refund-playwright.config.ts` | **11 PASS / 0 FAIL**: ordinary refund, 4x malformed-success replay, ordinary 4xx correction, tracked return, cashier denial, mobile 320/390, keyboard, double-click, unknown commit |

Earlier initial run had 10 PASS / 1 FAIL after response validation correctly rejected a **stale synthetic test response**; its test fixture was corrected and the final complete rerun yielded 11 PASS / 0 FAIL. This is browser-mocked API evidence, **not** a real PostgreSQL-backed refund acceptance. Screenshots are under `test-results/a02-refund/` in the isolated worktree (untracked QA artifacts).

## Unresolved & handoff

- **P0 backend dependency:** tracked partial-paid, partially delivered, physical return/restock, and credit-only cases are not implemented in the A01 approved full-undelivered API; the current UI keeps them explicitly disabled rather than inventing money/stock behavior.
- **P0 operational:** no real merchant mutations, live owner/cashier UAT, physical printer/scanner certification, fresh encrypted production DB/media backup or restored-copy migration gate were run in this UI-only task.
- Agent 00: independently review the response guard, integrate only after verification, coordinate further A01 API support before expanding partial-return UI, then run frozen-SHA backend+Chrome+recovery acceptance. This agent must not independently merge or deploy.
