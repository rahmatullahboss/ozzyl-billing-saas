# A00 — Original authenticated Warranty/Cash/Refund security at proposed 232 SQL

**Date:** 2026-11-29. **Base GitHub Main:** `2588baf29ae4339cb0ecc3bfcbb11bee9dc3e52f`. **Scope:** local test-only adapter and exact-schema qualification; no application/posting writer, original SQL, migration manifest, backup system or live customer data changed.

## Original source and review method

New `scripts/a00-232-warranty-boundary-qa.mjs` adapts the existing **source-owned original** `a00-v1-231-warranty-cash-role-tenant-qa.mjs` and `a00-v1-231-cash-only-privileged-tamper-qa.mjs` **only for the 232-ledger adapter flags and expected marker names**. The original real authenticated Fastify/PG18 scenarios, test expectations, protected Finance/Stock writers, locked signed claim, local Chromium and fault injection are preserved; no new fake API output or mocked original POST. It checks that each original nested acceptance marker and cleanup assertion are still literally bound, and the source-owned wrapper exits successfully with the final original receipt.

Usage:

```sh
NODE_ENV=test A00_232_WARRANTY_BOUNDARY_QA=YES node scripts/a00-232-warranty-boundary-qa.mjs cash-role
NODE_ENV=test A00_232_WARRANTY_BOUNDARY_QA=YES node scripts/a00-232-warranty-boundary-qa.mjs cash-only
```

The scripts refuse CI and inherited DATABASE URLs or PG* target environment, use a fresh isolated local disposable PostgreSQL18, explicitly stage **the 87 historical + 145 review-only proposals = 232**, perform **72→232** within a temporary non-production database and replay (0 newly applied), and remove only their own disposable QA resources. The adapter produces no admitted deployment artifact.

## Authenticated evidence obtained

**Cashier/tenant/shift `cash-role`: original PASS.** Actual source assertions require all six negatives:
1. Cashier cannot perform owner-authorized funded warranty cash downgrade (403).
2. Foreign-tenant claim GET preflight and write return 404 before replacement location leaks.
3. Original protected partial-return SQL rejects stale session epoch or wrong actor (42501).
4. Same SQL rejects foreign shop and forged session hash before Finance/Stock effect (42501).
5. Funded-cash withdrawal rejects unknown shift (23514), transaction fingerprint unchanged.
6. Funded-cash withdrawal rejects a legitimate-looking OPEN shift of the *wrong branch* (23514), balances unchanged.

Observed markers `A00_232_FUNDED_WARRANTY_CASH_ROLE_TENANT_BOUNDARY_PASS` and `A00_232_ORIGINAL_CASH_ROLE_AUTHENTICATED_FINANCE_BOUNDARY_PASS`.

**Privileged cash-only fault `cash-only`: original PASS.** Inside the disposable database only, an owner-created temporary test function deliberately removes the original `EXCHANGE_CREDIT` refund from an authentic source-bound funded warranty transaction and leaves CASH payout alone. The installed deferred G16/G10 refund constraint refuses COMMIT and restores the original ledger; the test must see `A00_232_SOLE_CASH_PRIVILEGED_FAULT_DEFERRED_DENIED_ROLLBACK_PASS`. Original authenticated Finance, funded Warranty 6/6, zero-backed refund and persisted Nonstock salvage also remain PASS under the same suite. Observed markers `A00_232_CLAIM_BOUND_CASH_ONLY_PRIVILEGED_TAMPER_FENCE_PASS` and `A00_232_ORIGINAL_CASH_ONLY_AUTHENTICATED_FINANCE_BOUNDARY_PASS`.

The first wrapper implementation incorrectly demanded *all nested markers* in the top-level source-owned summary stdout; original nested scripts explicitly validate them but summarize only last lines. Original SQL scenarios succeeded, but the adapter correctly returned nonzero. Fixed by requiring source-owned nested assertion statements and original final receipts instead. The second initial cash-only attempt similarly demanded a cleanup marker in top-level summary stdout even though original script already asserted it; removed that redundant stdout requirement. Subsequent both original adapters PASS. Do not count initial adapter failures as SQL source defects or conceal them as initial passes.

## Limits

**These are A00-authored local PG18 software acceptance results, not independent A2 or A6 certification.** This does not prove real merchant cash handover, real Android/thermal printer, current installed Production SQL 232 admission, independent encrypted R2 database/private-media restored-app smoke, or an actual Production cutover. Reuse original 232 records for the unchanged paths; never bypass `AGENTS.md`, live CP88, 72 installed ledger, or `ADMISSION_HOLD`.
