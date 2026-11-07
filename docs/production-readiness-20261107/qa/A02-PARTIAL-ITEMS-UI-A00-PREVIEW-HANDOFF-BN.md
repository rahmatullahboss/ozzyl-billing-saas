# Agent 02 — PARTIAL_ITEMS Refund UI + Agent 00 Read-only Preview Handoff
**Date:** 2026-11-07 (Asia/Dhaka)
**Frontend owner:** Agent 02
**Backend base:** `ebcc45dbfba4892986f41482e9d85f34f980469f` (A01 migration 027, PARTIAL_ITEMS)
**Prior frontend:** `b782a0048d782e5bf6f3a944965ac15dc3491d2f` (FULL_RETURN), `1191b4ce96669c4418823ec23c332d147f583ce7` (ordinary refund response validation)
**Isolated worktree:** `/data/pos/ozzyl-billing-golive-a02-partial-items-20261107`
**Branch:** `feat/refund-ui-partial-items-a02-20261107`

## Implemented — Agent 02 owns only frontend/client and tests

- Existing Order Details now offers two explicit choices: **পুরো মেমো রিটার্ন** (existing) or **পণ্যভিত্তিক আংশিক রিটার্ন** (new). No normal-checkout work added; partial dialog lazy-loaded as separate 15.96 kB JS chunk. Ordinary refund and terminal FULL_RETURN/FULL_UNDELIVERED retained; previous ordinary refund response guard is included in ancestry via cherry-pick.
- Partial item UI selects **received/inspected quantity** and **undelivered cancel quantity** separately for each physical line; both are bounded by real original handover and cumulative 027 return fields. Restockable vs damaged/nonrestockable is explicit; default is **nonrestockable**, never automatic stock increase. A checkbox is mandatory for physically received pieces. Non-delivered reservation cancellation cannot invent physical receipt.
- Existing adjusted total, recorded refund, net received and current due are shown separately. Only **server-returned verified quote** supplies the **new** event credit, cash outflow, adjusted due and released/restocked inventory. Money input uses exact string-to-BigInt poisha conversion, no floating arithmetic or arbitrary client-generated credit.
- Quote success is tied to invoice ID, original order updatedAt, prior cumulative credit, exact selected quantities/dispositions, a consistent discount-adjusted total, net collection and due. Every draft change clears quote/confirmation. Quote must be fresh (<2 minutes). Before money POST the client reloads the memo to compare updatedAt, historical refund/credit and eligibility. A01's invoice lock + expectedCreditBeforeMinor still authoritatively fences concurrent events.
- A single owner financial confirmation is required. On submission, use exact `PARTIAL_ITEMS` payload and idempotency key. Network/5xx/malformed-2xx **unknown outcome** freezes exact body + key; same-key retry only. 4xx (including `STALE_RETURN_VERSION`) blocks further submission until fresh memo open. Do not permit Cashier.
- Repeated partial events leave `POSTED` order active. After successful POST, the page waits for **fresh detail matching cumulative credit/refund/due** before enabling another operation. Existing handover quantity input now subtracts **returnedUnhandedQuantity**. Payment progress reflects adjustedTotal/netReceived, and return financial summary is also shown for active adjusted invoices.

## **A00 blocker: missing mandatory read-only quote API**

A01 `ebcc45d` implements `POST /api/shops/:shopId/orders/:invoiceId/returns` for `scope:'PARTIAL_ITEMS'` with server-side authoritative pricing. **It does NOT implement any read-only quote endpoint**. Browsers must **never use a guessed client calculation** to enable this mutation. Current UI exposes safe draft and preview button but keeps final submit **disabled** until a verified real backend quote is received. Native PG currently returns HTTP 404 for the quote endpoint; our test confirms **zero PARTIAL_ITEMS ledger writes** in that case. Do not consider PARTIAL_ITEMS UI live-ready until A00 implements, reviews and verifies this route.

### Proposed minimal A00 API, no SQL migration required

**POST** `/api/shops/:shopId/orders/:invoiceId/returns/preview` — a **strictly read-only** evaluation, despite POST request body. Accept owner session, active subscription, same tenant FORCE RLS; **no payment, credit, return, audit, idempotency or stock INSERT/UPDATE/DELETE**. Use consistent snapshot / read-only transaction; compute using A01's *same* original-discount line-allocation and cumulative 027 return logic, including delivered vs unhanded limits, previous partial events, current funds and stock SALE evidence. Errors: 403 owner revoked, 404 foreign/closed/missing, 409 stale/invalid selection or negative due, 422 invalid. It must not auto-execute manual bank/mobile/provider refund.

Request (no idempotency key; exact selection):
```json
{
  "scope": "PARTIAL_ITEMS",
  "refundAmountMinor": 0,
  "items": [{
    "invoiceLineId": "<same-shop line UUID>",
    "quantity": "1",
    "receivedQuantity": "0",
    "inspected": false,
    "restockable": false
  }]
}
```

Required successful response, with actual authoritative numbers (numbers below are **synthetic illustration**, not production quote):
```json
{
  "scope":"PARTIAL_ITEMS",
  "invoiceId":"<invoice UUID>",
  "orderUpdatedAt":"<ISO exactly matching GET /orders/:invoiceId order.updatedAt>",
  "verified":true,
  "quotedAt":"<current UTC ISO>",
  "expectedCreditBeforeMinor":0,
  "expectedCreditMinor":9500,
  "refundAmountMinor":0,
  "cumulativeCreditMinor":9500,
  "cumulativeRefundMinor":0,
  "adjustedTotalMinor":38000,
  "netReceivedMinor":20000,
  "dueMinor":18000,
  "allReturned":false,
  "items":[{
    "invoiceLineId":"<same-shop line UUID>",
    "quantity":"1","receivedQuantity":"0","inspected":false,"restockable":false
  }],
  "effects":[{
    "invoiceLineId":"<same-shop line UUID>",
    "returnedQuantity":"1","receivedQuantity":"0",
    "creditMinor":"9500","releasedPieces":1,"restockedPieces":0
  }]
}
```

**Fields are binding frontend contract** (see `TrackedPartialQuoteDraft`, `TrackedPartialQuote`, `acceptPartialQuote`). Server should return the same item selection/quantities/dispositions and `effect.creditMinor` as *decimal string*; all aggregate money is a safe-integer number in poisha; `releasedPieces/restockedPieces` are exact nonnegative integer physical units. Quote **does not authorize a future write by itself**: A01 POST must recompute everything under invoice/stock locks, match `expectedCreditBeforeMinor` and `expectedCreditMinor`, and reject changed money, delivery or stock. Quote must not accidentally grant cashier refund permission. A00 should add native PG tests for quote POST creating **zero** event/stock/refund/audit writes, parallel read vs writer, revoked owner, foreign shop, matching 027 discount rounding and stale quote.

If A00 prefers a different route, first update the client adapter, its contract tests and E2E fixtures together; do not quietly enable without an explicitly accepted preview. Existing tests assert the proposed path and response. Agent 02 has **not** edited A00 or A01 worktrees and has not modified any backend or SQL.

## Exact executed QA / evidence

| Command in A02 worktree | Result |
|---|---|
| `npm ci --prefer-offline --no-audit --no-fund` | PASS, 258 packages |
| `node --import tsx --test browser-tests/refund-api.unit.ts` | **13 PASS / 0 FAIL / 0 SKIP** |
| `npm run typecheck` | PASS, 0 TypeScript errors |
| `npm run build` | PASS, frontend/API; pre-existing >500 kB bundle warning; lazy partial-return chunk is 15.96 kB |
| `node node_modules/@playwright/test/cli.js test --config browser-tests/refund-playwright.config.ts` | **21 PASS / 0 FAIL / 0 SKIP** (native Chrome, 320px/390px, verified-quote fixture, malicious quote, same-key unknown commit, repeated event, owner/cashier, mobile focus) |
| `A01_FULL_SUITE=1 npx tsx scripts/verify-a01-refund-qa.ts` | **134 PASS / 0 FAIL / 4 opt-in SKIP** of 138 native tests on fresh disposable PostgreSQL; 23 migrations applied, rerun 0 changes; includes Agent02 real Fastify client adapter test for three PARTIAL_ITEMS events, damaged nonrestock, stock receipt, strict quote 404/no mutation and different-key concurrency |

**Native adapter proof:** `tests/agent02-refund-client-pg.test.ts` exercises actual Fastify injection + PostgreSQL with the SAME `getTrackedOrder`, `trackedPartialAvailability`, `requestPartialQuote` (expected 404) and `returnTrackedOrder` functions as the frontend. Synthetic-only backend-contract calls in the native adapter test use known expected credit as a test assertion; **the shipped browser UI does not bypass a missing quote**. A01's native tests separately cover discount 2,500 poisha on 5-piece order, multiple events, races, RLS, legacy/terminal refund and immutability. QA database disposed; no real merchant data affected.

The four SKIP tests are R02 media DB, R06 real-audit DB, R10 optional Chrome matrix, and R10 specialized QA. These are **not PASS**. A01's synthetic restore currently fingerprints **28 legacy tables and 22 FORCE-RLS tables**, not the two new migration 027 tables; production restore/backup remains BLOCKED. Neither an encrypted live production R2 DB/media backup nor restored-production-copy migration/UAT was performed here.

## Owner integration actions

1. Agent 00 must implement/approve the quote API, preserving strict read-only semantics and the event-money-price invariants; Agent02 client deliberately refuses 404/malformed/stale responses.
2. Agent 00/06 must reconcile historical customer statement, receipt, CSV and report duplication/reconciliation for multiple partial refund events (see A01 handoff). Do not enable financial posting solely on A02 Chrome fixtures.
3. Independently verify two-tenant/Owner-Cashier actual browser-to-PostgreSQL E2E on one frozen RC SHA, performance on live network, new 027 tables in fresh R2 backup/independent restore; migration collision and rollback safety, physical POS58/POS80/scanner UAT.
4. No merge, push or deploy performed by A02. Agent 02 local readiness: **frontend implementation PASS, production PARTIAL_ITEMS submission BLOCKED pending A00 verified preview API**.
