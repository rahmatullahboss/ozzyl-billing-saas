# Ozzyl Billing — Warranty Exchange browser recovery fail-closed

**Date:** 2026-11-28. **Base GitHub main:** `725ef7631f25c493493dbf83e75fbe60d77015dd`.
**Scope:** Existing `web/WarrantyExchangePanel.tsx` pending exchange pointer and idempotency. No new SQL, finance/stock writer, API, external payment, provider, release feature enablement, or production DB mutation.

## Reproduced defect

Before this change, the React UI set its `attempt` and in-memory `pending` pointer and executed `api(...,'POST',...)` even when `localStorage.setItem` threw. The catch explicitly allowed proceeding with an in-memory-only pointer. If the WebView/browser crashed after a possibly committed POST, no durable idempotency key survived to check the original transaction receipt. A pre-existing stale local pointer could also be overwritten before React's asynchronous storage-loading effect synchronized its state.

## Fix

`persistWarrantyExchangeBeforePost` verifies a scoped claim UUID and idempotency key; first reads storage and refuses to overwrite **any** prior unresolved pointer (including malformed old data), then writes the exact JSON and verifies read-back equality before any network mutation. Storage read/write failure, quota denial, silent no-op, and bad pointer all **abort before POST** with a visible message. `attempt.current` and React `pending` state are set **only after** a verified durable save. Existing same-key receipt verification, no automatic retry, physical stock and Finance authority remain unchanged.

## Exact evidence

- First new unit test failed because the helper did not exist; added helper and reran `node --import tsx --test tests/warranty-exchange-pending-storage.test.ts`: **4/4 PASS** covering persisted identity, quota exception, silent storage no-op, read denial, existing/malformed pointer, invalid key.
- `NODE_ENV=test node scripts/a00-warranty-exchange-pending-browser-qa.mjs`: actual React component in Chromium 390px, synthetic mocked transport only, **both PASS**:
  1. Quota error causes explicit UI alert, **zero Exchange POST**.
  2. Storage restored, exactly one simulated network-uncertain POST with matching stored key; POST not retried; key retained on browser reload and receipt recovery UI shown.
- Related original `test:e2e:warranty-exchange` preserved and extended with the new source browser test.

## Release constraints

This is a recovery safety fix, **not** G16 ACTIVE Warranty/Exchange posting certification. The previously known canonical writer mismatch `G10_ACTIVE_LOCATION_WRITER_PENDING` and original financial/stock atomic acceptance remain release blockers. Complete installation census, production migration admission, independent V1 certification, production Android key and physical scanner/printer UAT are still HOLD. No deploy or DB migration authorized by this patch.
