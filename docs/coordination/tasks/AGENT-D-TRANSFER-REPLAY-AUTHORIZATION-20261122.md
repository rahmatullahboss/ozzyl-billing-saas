# Agent D G16 transfer replay authorization — 2026-11-22

Base: A00 57 candidate checkpoint 4bb0c49ccb07d9a1bf2bcb90937f04f18dd6c5e6. Branch: task/final-agent-d-g16-fulfillment-20261122.

## Executable change
A committed request key no longer bypasses current source/destination grant checks for dispatch and receipt or the current origin grant for reverse receipt. Re-authorize within the existing replay transaction after matching actor/digest, without applying the original physical mutation again. Receipt also rechecks quarantine location and owner-only loss permission. No new schema, ledger, stock or financial authority. Existing creation authorization and transaction/stock writer unchanged.

## Evidence
- `node --import tsx --test tests/g16-transfer-replay-authorization.test.ts tests/g16-branch-warehouse-contract.test.ts tests/g16-location-transfer-guards.test.ts`: 54/54 pass (8 new regression cases, no skip).
- `npx --no-install tsc --noEmit`: pass before native fixture-only edits.
- Isolated PostgreSQL 18 container, loopback 55580/g16qa, 87 registered migrations applied. `timeout 600 node --import tsx scripts/g16-pg18-runtime-qa.ts`: first 31 named groups passed, including authorized dispatch and receipt same-key replay, revoked destination grant denial on both prior keys, no extra stock events, conservation, concurrent sale and transfer, and authenticated checkout. Suite stopped at next Finance shift test at G16_SHIFT_ORIGINAL_WRITER_REQUIRED (42501); full suite NOT certified. No production access or migration admission.
- Remaining: independent full combined candidate certification, cross-branch same-line allocation, original return/expiry/finance and other custody integration. No new migration candidate from this patch. A00 to reconcile with newer combined agent baseline; no main merge or deployment by D.
