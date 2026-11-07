# Agent 02 — P0 PARTIAL_ITEMS synchronous submit race repair (2026-11-07)

## Source and isolation

- Frozen failing integration base: `8540d44fae11a5fcd8dcaa62a782b6aa8d2176c8`.
- Independent original NO-GO: `docs/production-readiness-20261107/qa/A04-FINAL-INDEPENDENT-8540D44-NOGO-BN.md`.
- Isolated worktree: `/data/pos/ozzyl-billing-golive-a02-sync-submit-20261107`.
- Branch: `fix/a02-partial-return-sync-submit-20261107`.
- Changed product code: **only** `web/retail/PartialReturnDialog.tsx`; new regression in `browser-tests/refund-ux.spec.ts`. No API route, SQL/migration, ledger, stock, checkout, FULL_RETURN or authorization changes. No main merge, push or deploy.

## Root cause, fix and invariant

The old handler set `inFlight.current=true` **after** `await getTrackedOrder(...)`. Two genuine native DOM clicks in the same event loop each entered that read preflight and later allocated different idempotency keys. Real database committed only one event, but lost first acknowledgment and second 409 caused unsafe UI state.

- The first click now **synchronously** sets `inFlight.current=true` and `setPosting(true)` before its first awaited operation. Later clicks return immediately and cannot enter preflight.
- Fresh action: after matching the verified server quote/draft and checking quote freshness, freeze `{key:newOrderKey(), body}` in `attempt.current` **before** awaited GET. The confirmed money, item quantities, stock disposition and idempotency key never change after financial submission begins.
- Preflight GET error or stale order clears that attempt because **no return POST** was issued; operator must get a fresh verified quote.
- The first POST response can be lost after an actual server commit. The exact frozen attempt is retained across network failure, 5xx, malformed 2xx, 408 and `IDEMPOTENCY_IN_PROGRESS`; the retry skips first-action preflight and POSTs the **identical request/key**. The backend safely replays its prior committed response with HTTP 200.
- A known non-retryable 4xx (e.g. stale quote/revoked Owner) clears attempt and blocks new actions pending memo reload. The synchronous lock is released by **only the original owner** in outer `finally`.
- The dialog cannot close while an uncertain committed return is awaiting same-key retry; SUCCESS is rendered only after a valid actual return response.

## Independent Agent 04 exact adversarial reproduction

The original Agent 04 Playwright test was copied **byte-for-byte**, verified SHA256:

`c2be273377bc96ca985667dc0ff89e24b40258fdb400235e63ffda73a85e2330`

The runner was copied only into this isolated QA worktree, with a **local expected-SHA override** for validating this new patch; the actual adversarial Playwright test/assertions were untouched. Both QA-only copies are left untracked during verification and excluded from the final commit.

Executed on the frozen baseline plus this local patch:

`NODE_ENV=test node scripts/agent04-final-chrome-qa.mjs browser-tests/agent04-final-real-partial.spec.ts --grep lost`

**PASS 1/1, 0 FAIL/SKIP.** Native Chrome + real Fastify + fresh disposable localhost PostgreSQL. Actual evidence:

`A04_DOUBLE_CLICK_EVIDENCE {"requestCount":1,"distinctKeys":1,"firstCommitted":true,"creditEventCount":1,"refundEventCount":0,"alerts":["Failed to fetch — ফল অনিশ্চিত..."]}`

The same-key retry returned **HTTP 200 `replayed:true`** and the UI showed the successful partial-return event, as required by the unchanged Agent04 assertions.

Full original A04 browser workflow: `NODE_ENV=test node scripts/agent04-final-chrome-qa.mjs` — **3 PASS / 0 FAIL / 0 SKIP**: three real PARTIAL_ITEMS return events, real FULL_RETURN, and the exact duplicate-click/lost-ACK race.

## Own regression and native QA

| Executed command | Result |
|---|---|
| `node node_modules/@playwright/test/cli.js test --config browser-tests/refund-playwright.config.ts` | **22 PASS / 0 FAIL / 0 SKIP** (A02 Chrome fixtures, including a new same-turn double-click *before deliberately slowed preflight GET*) |
| `A01_FULL_SUITE=1 npx tsx scripts/verify-a01-refund-qa.ts` | **148 PASS / 0 FAIL / 4 SKIP** from 152 native tests, real Fastify/disposable PostgreSQL |
| `npm run typecheck` | PASS, zero TypeScript errors |
| `npm run build` | PASS, Vite + API; existing main chunk >500 kB warning, non-blocking |
| `git diff --check` | PASS |

In the new A02 fixture test, **only one preflight GET and one original POST** precede the unknown-result error; same-key retry makes no second financial preflight, POSTs the identical payload/key and shows a valid success. Subsequent post-success page refresh GET is not mistaken for a duplicate financial preflight.

Native 4 SKIPs remain opt-in suite gates; they are **not PASS**. Local disposable QA snapshot is not a certified restored production copy; live merchant, physical printer and bank/stock operational signoffs remain independent.

## Integration handoff

- **Agent 00:** cherry-pick/review this isolated Agent02 race fix against the correct A00 integration branch without replacing migrations 025–027, quote API or Agent06 reporting work; rerun frozen full-SHA QA. Do not deploy solely on this local PASS.
- **Agent 04:** independently rerun its **unchanged** browser test against the next pinned integrated SHA, especially real two-click/lost ACK, one POST/key/ledger row and same-key replay. Verify duplicate submits, shop Owner/Cashier and financial report snapshots. The original A04 8540d44 NO-GO is a historic finding and this local PASS is not an independent final GO.
- **Agent 05:** confirm the separate production DB/media backup, R2 restore and hardware/live UAT gates.
- Owner/Agent02 scope verdict: **P0 UI race fixed and locally reproducible PASS**. No merge, push, PR, deploy or production mutation.
