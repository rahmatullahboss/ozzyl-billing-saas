# Agent 02 — FULL_RETURN UI/API Integration (2026-11-07)

## Identity and ownership

- Backend base: `334c1cadfbac9a898ebdf3043fa495f6c65475ef` (Agent01).
- Preserved previous Agent02 ordinary refund response validation: `1191b4ce96669c4418823ec23c332d147f583ce7`, cherry-picked in isolated worktree as `fb83d59`.
- Worktree: `/data/pos/ozzyl-billing-golive-a02-full-return-20261107`
- Branch: `feat/refund-ui-full-return-a02-20261107`
- Scope: exclusively frontend UI, client API adapter, related CSS/Chrome fixtures and own PG integration test. Backend, SQL and shared contracts were **not edited**. No merge/push/deploy.

## Implemented behavior

- Reused existing `FULL_UNDELIVERED` for fully paid, wholly unhanded tracked memo; ordinary full-pay quick checkout and ordinary full refund untouched.
- Integrated A01's `FULL_RETURN` as one terminal **whole-memo** return for partially paid, partially delivered, fully delivered, and delivered-with-zero-pay physical tracked goods. Original invoice/payment/handover events remain immutable.
- Financial preview separates original total, actual received/refundable manual money-out (exact collected only), whole-face-value credit adjustment (not cash), remaining due now versus zero on terminal return, and unhanded reserved piece release. This is NOT an item-wise partial credit adjustment.
- Every delivered invoice line must be explicitly confirmed as physically received and inspected with its own non-prechecked checkbox; form requires *all* physical inspections and a separate final financial confirmation. Backend receives exact original `deliveredQuantity` and `inspected:true` for each delivered line. Restock is based only on original tracked SALE records and verified physical receipt; never on unhanded reservations. Actual returned stock count is shown from the backend success record, not guessed from quantity.
- Zero-paid delivered memo uses `refundAmountMinor:0`, no method/reference, receives a credit-only return and never claims a refund record or payout. Zero-paid/zero-delivered memo directs operator to ordinary Cancel.
- Owner-only; cashier tracked orders action absent. Duplicate-click guarded; 5xx/network/malformed-2xx retains the exact frozen payload + idempotency key, leaving the modal locked to retry. 4xx requires fresh memo reload. Success shows immutable event ID, date, refunded cash amount, credit, remaining due, released reservations and physically restocked pieces.
- Unsafe missing/legacy financial detail, unequal payment/handover records, mismatched amount, unsupported service line, already closed memo, invalid quantity or state all fail-closed with explanation.
- **Item-wise / quantity-only partial return leaving the rest of a memo active is NOT supported or represented as complete.** This is a P0 business feature gap until A01/A00 build and certify a separate append-only partial-credit contract.
- No new dashboard, expense/GL, bank/card provider reversal, stock warehouse workflow, backend, migration or new user permission.

## Exact QA and reproducibility (all commands executed in this worktree)

| Command | Verified result |
|---|---|
| `npm ci --prefer-offline --no-audit --no-fund` | PASS; 258 installed |
| `node --import tsx --test browser-tests/refund-api.unit.ts` | 9 PASS / 0 FAIL / 0 SKIP |
| `npm run typecheck` | PASS, zero TS errors |
| `npm run build` | PASS, Vite + esbuild; existing >500 kB frontend chunk warning, non-blocking |
| `node node_modules/@playwright/test/cli.js test --config browser-tests/refund-playwright.config.ts` | **15 PASS / 0 FAIL / 0 SKIP**; Chrome fixtures, 320/390px, multi-line inspections, keyboard, legacy/partial/zero-paid returns, same-key replay, cashier denial |
| `npx tsx scripts/verify-a01-refund-qa.ts` | **21 PASS / 0 FAIL / 0 SKIP** on fresh random disposable PostgreSQL; migration 026+025 applied, migrator second run 0 applied |
| `A01_FULL_SUITE=1 npx tsx scripts/verify-a01-refund-qa.ts` | **132 PASS / 0 FAIL / 4 gated SKIP** (136 native tests), includes **new Agent02 client adapter -> actual Fastify API -> native PG**; 28-table disposable restore and 22 FORCE RLS verified; migrator twice PASS |

**Concrete backend-response integration:** `tests/agent02-refund-client-pg.test.ts` creates synthetic local shop/customer/stock/order using actual Fastify routes + PostgreSQL, fetches real order detail through UI adapter, checks the availability decision, sends `FULL_RETURN` through the same frontend `returnTrackedOrder` function, verifies real response, idempotent replay, SQL refund/return/stock event once, physical & reserved stock, old `FULL_UNDELIVERED` compatibility, and zero-paid delivered no-cash-return. It runs inside disposable PostgreSQL with strict localhost, role, database-name and environment guards. Database was dropped after test.

Four environment opt-in SKIPs in full suite (not counted as pass): independent R06 real DB audit, R02 isolated media, R10 browser matrix, R10 specialized R02/R06/R09. Dedicated focused Chrome suite was separately exercised. Existing build warning: 644.86 kB Vite main chunk; performance on real merchant network is unmeasured.

## Handoff and outstanding gates

1. Agent00 verify backend source `334c1cad` and migration **026** have no conflict with other agents and that both code paths are merged together; this UI must not deploy before its backend. Independently review this commit and run frozen final-SHA real API + Chrome + finance/security QA.
2. Agent01/A00: separately design item-wise bounded partial return and credit-only/deferred-refund policy (P0 still OPEN); do not re-purpose terminal `FULL_RETURN`.
3. Human/device/live UAT, fresh encrypted real production DB/media R2 backup and **independent restored-production-copy migration** are NOT certified by this UI-agent task. Synthetic disposable restore is not the production restore gate.
4. No real merchant data changed. No merge, push, deployment, direct production DB query or R2 backup was performed by Agent02.

**Agent02 scoped verdict:** UI + real-backend contract integrated and local QA PASS. Whole-product full-production release remains **NO-GO** pending A00 independent signoffs and open P0/operational gates.
