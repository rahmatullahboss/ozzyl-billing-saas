# A00 — Warranty Exchange uncertain receipt: never blindly discard the only key

Date: 2026-11-28. Exact base GitHub Main: `3b3053fba76077223eedb2c5bf7d50acfb7db941`.

## Reproduced failure

Existing owner Warranty Exchange UI allowed `Discard after checking history` when a protected Exchange POST's outcome was uncertain. The click used only a local `window.confirm`, not authoritative server receipt/stock/refund reconciliation, to call `clearPending()` and delete the original durable idempotency key. A user could then POST a **new key** for a transaction which may already have committed. An `exchange-receipt` GET returning `{committed:false}` is **not a definitive negative proof** if source receipts cannot be verified, the request remains in flight, or the ledger is not yet reconciled.

## Narrow UI fix

Removed only the local browser-confirm discard control from the original `web/WarrantyExchangePanel.tsx`, replacing it with bilingual guidance to retain the recovery key and contact an administrator when authoritative verification is unavailable. Retained genuine `Verify committed receipt` action; it removes the pointer only when the response contains matching committed `claimId` and original `requestKey`. The existing definite 400/401/403/404/422 reject path and original source server writer remain unchanged. No SQL, runtime backend code, alternative finance writer, paid status, or customer data changed.

## TDD / scoped evidence

1. Added a source-backed, real React+Chromium case to existing `scripts/a00-warranty-exchange-pending-browser-qa.mjs`: actual unknown-network POST, browser reload, server response `{committed:false}`, then assert **no local discard action** and original key still in storage.
2. Red test **failed** `1 !== 0`: a local discard button existed despite unverified receipt.
3. After minimal UI change, `npm run test:e2e:warranty-exchange` **PASS**: original Agent B Chromium, signed-terms reconfirm, storage failure zero POST, preserved key on uncertain reload, and `A00_WARRANTY_EXCHANGE_NO_BLIND_RECOVERY_DISCARD_PASS`.
4. Four protected recovery-storage unit cases **4/4 PASS**; `npm run typecheck` **PASS**.

## Release boundary

This safety patch does **not** establish G16 ACTIVE Warranty/Exchange real POST acceptance or add a safe negative-outcome cancellation API. Operator must use canonical source history and an audited recovery process before introducing any new request. Release remains **HOLD**: all-installation migration census/admission, 144 proposed SQL, original owner+Finance/stock E2E, independent whole-V1, physical Android hardware and production signing remain pending. This change is eligible for Main source merge only, not deployment.
