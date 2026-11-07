# Agent 03 — Independent read-only finance/security source review
**Date:** 2026-11-07 Asia/Dhaka. **Reviewed baseline:** `cd79b2c` with F4/F5 (before Agent01/02 unmerged changes). **Status:** static findings, dynamic repro still required. No user data accessed, no source change made by Agent03.

## P1 candidates identified with exact source evidence
1. **Historical collection-day report may shrink after refund.** `src/order-delivery-repository.ts:303-313`, query in `orderReport`: all-shops-date aggregate `invoice_payments` filters joined `i.status='POSTED'`; ordinary full refund changes status to `REFUNDED`, so original D1 cash collection is excluded from D1 `receivedMinor` even though payment ledger event remains. F4 sales report records original collection by payment date and refund outflow separately (`src/app.ts` F4 date flow). Potential cross-report mismatch. Reproduce with D1 payment/D2 refund in **disposable PostgreSQL** before deciding fix; preserve historical inflow.
2. **Owner void may have a TOCTOU authorization gap.** `src/app.ts` owner/subscription authorization appears before invoice lock/void transaction; no evident membership/subscription recheck at commit serialization point. Reproduce with one connection holding invoice row lock and second disabling owner membership/subscription while pending request waits; expect fail-closed (403) with no stock/status mutation. Do not weaken existing owner check or trigger.

## A01/02 return-specific high-value tests
- Owner-only despite ordinary cashier refund opt-in; tenant cross-shop, expired/revoked membership at lock wait, safe idempotency replay and same-key mismatch.
- Full-paid or partially-paid **undelivered** return: original sale, collected cash, separate recorded refund, credit adjustment and due reconcilable; exact reservation release once; no physical restock; no phantom negative available stock. Paid/full, partial and zero all need explicit decision.
- Partially delivered goods **cannot** automatically restock without proven receipt; unsupported cases fail-closed 409; no misleading UI.
- New append-only return event RLS/grants, 025 migration twice, app-role inability to mutate historical money/stock, F4 refunds and F5 seven checks incorporate any new event (or explicitly document that new feature is not finance-certified).
- Same DB transaction vs order collect/handover/void, 2-tenant authorized E2E and financial fingerprint snapshots.

## Limits
Agent03 accepted independently executed Agent00 baseline 108 PASS, 0 FAIL, 4 SKIP; browser 10 PASS; specialized 8 PASS; ops 18 PASS as external evidence, not its own new execution. It did not verify dynamic repro or the new candidate. Unknown-commit/timeouts, actual device UAT, scheduled R2 restore and live merchant workflows remain unproven. Final independent code QA must be repeated after exact candidate SHA freeze.

**Initial verdict:** two P1 candidates to reproduce; tracked refund/return still P0 feature gap at baseline, not an existing unsafe endpoint because it is fail-closed.
