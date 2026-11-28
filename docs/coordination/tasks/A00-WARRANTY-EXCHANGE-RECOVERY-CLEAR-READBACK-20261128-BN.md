# A00 — Warranty Exchange recovery pointer deletion must be verified

Date: 2026-11-28; source baseline GitHub main `17671fd6164421d843e653d2cc081bc26fa3c409`.

## Existing defect

After a real committed Warranty Exchange POST/GET receipt or a definite 4xx pre-write rejection, `web/WarrantyExchangePanel.tsx` called `localStorage.removeItem(pointerKey)` in a try/catch that swallowed errors, then **always** set React `pending=null` and `attempt=null`. When browser storage refused deletion or silently ignored it, the UI claimed recovery was cleared even though the durable key remained. Worse, unguarded deletion by shop-key alone could destroy a pointer replaced by another exact claim/request between state snapshots.

## Scoped TDD fix

- Added `clearWarrantyExchangeRecoveryPointer` to the **existing** `web/warranty-exchange-pending.ts` module, used for original POST preflight. It checks original shop-scoped key, exact claim UUID and opaque idempotency identity, reads exact stored serialized pointer, denies mismatch or malformed data, deletes only that key, then verifies it is actually absent. Exceptions and silent no-ops return **false**, not fake success.
- Updated existing `clearPending(pointer)` to clear React state **only after** durable deletion read-back. If deletion fails, original key and pending state stay intact, and the UI shows a bilingual recovery warning. The successful POST path uses its local command pointer; the GET receipt path uses the persisted pending pointer. On a definite rejected POST, the original key is cleared only if verified. No new POST, stock, payment, ledger, invoice or database routine introduced.

## Evidence

The source test was added first and failed because the new helper was absent. After implementation:

- `node --import tsx --test tests/warranty-exchange-pending-storage.test.ts`: **7/7 PASS**. Includes mismatched claim/key, storage read denial, corrupt pointer, removeItem throw and silent-no-op cases.
- `npm run test:e2e:warranty-exchange`: **PASS**. In actual React/Chromium 390px, browser storage deletion fails after mocked authenticated committed receipt: key remains and recovery warning appears; remove permission restored, same original receipt re-verified, key removed with readback; **zero duplicate POST**. Existing uncertainty, no-blind-discard, owner reconfirmation cases also PASS.
- `node scripts/agent2-warranty-exchange-app-chromium-qa.mjs`: original independent **6/6 mock preview scenarios PASS**, including 2 simulated posted receipts and funded cash owner acknowledgement.
- `npm run typecheck` PASS; `git diff --check` PASS.

**Limitations:** Mock Chromium evidence does not establish an authenticated real Postgres money/stock commit. A fresh frozen SHA full Warranty security runner exceeded the orchestrated test deadline after actual disposable PG18 231 migration and COGS role PASS; it left a labeled disposable test container which was identified as orphaned (no active parent process) and removed. That incomplete run is **NOT PASS** and is not used as final certification. Original positive authenticated candidate SQL source must remain untouched. The 72-row live Production migration history and owner estate attestation remain distinct.

## Release status

**Main source integration allowed, production deployment HOLD.** Required: complete installation census/raw history, 144 proposed SQL admission, original G16 ACTIVE physical+Finance independent certification, actual Android10 scanner/POS58/POS80 hardware UAT, owner signing/release and controlled post-deploy verification. No production database was touched by this work.
