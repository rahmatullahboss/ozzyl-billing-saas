# A00 — Authenticated PostgreSQL18 Warranty/Finance browser fixture signoff order

**Date:** 2026-11-28. **Source baseline Main:** `3bcfafbd76dcaa9bb3acbb0ca993cc84325d3cf0`.
**Scope:** Source-owned original `scripts/agent2-warranty-app-auth-chromium-pg18.ts` QA harness only. No production code, migration SQL, API contract, stock/Finance writer, database data, or application flag modified.

## Verified failure and root cause

After the recent owner-reconfirmation UI safety change, the original authenticated Chromium harness called `I authorize this exact quote` **before** `I physically disbursed the exact customer cash`. By contract, the latter changes the signed physical cash evidence and deliberately invalidates the previous owner signoff. The old harness expected the POST button to remain enabled immediately afterward, violating the new safe workflow. The fresh disposable PG18 runner `A00_FUNDED_EXPLICIT_DISPOSABLE_QA=YES A00_CASH_AUTH_BROWSER_QA=YES NODE_ENV=test node scripts/agent3-warranty-cash-pg18-qa.mjs` initially exited **1**, at original `scripts/agent2-warranty-app-auth-chromium-pg18.ts:86`, `false !== true`. Before the browser failure, the original real PG18 transaction checks passed original 87 plus pinned 110 QA migrations, source/tenant authorization, zero-backed EQUAL/UPGRADE/DOWNGRADE 3/3, stale terms rollback, and payout-less refund 422.

## Corrected test, without weakening production control

Preserved old owner-first check to prove that **actual customer cash handover invalidates that owner check**; added explicit assertions that the owner checkbox resets and POST remains disabled. Only then does the original authenticated Chromium fixture repeat `I authorize this exact quote`, and assert POST is now enabled. No database command/order or business rule changed.

## Source-owned real test evidence

**Positive owner cash/browser mode:**
`A00_FUNDED_EXPLICIT_DISPOSABLE_QA=YES A00_CASH_AUTH_BROWSER_QA=YES NODE_ENV=test node scripts/agent3-warranty-cash-pg18-qa.mjs`
- **EXIT 0**, 37.123 seconds
- **A00_AUTHENTICATED_CHROMIUM_CASH_REAL_COMMIT_RECEIPT_REPLAY_PASS**
- **AGENT3_FUNDED_DOWNGRADE_REAL_PG18_500_CASH_1500_INTERNAL_COMMIT_PASS**
- Zero-backed original 3/3 genuine atomic commits; stale signed amount rollback; original restricted actor denied; immutable original 87 ledger; **DISPOSABLE_PG18_DESTROYED**.

**Full non-browser concurrency / funded mode:**
`A00_FUNDED_EXPLICIT_DISPOSABLE_QA=YES NODE_ENV=test node scripts/agent3-warranty-cash-pg18-qa.mjs`
- **EXIT 0**, 63.747 seconds
- **AGENT3_ACTUAL_CASH_REFUND_POSITIVE_ROLLBACK_CONCURRENCY_PASS**
- **AGENT3_EXISTING_FUNDED_EQUAL_UPGRADE_2_OF_2_STILL_PASS**
- **AGENT3_FUNDED_DOWNGRADE_HTTP_DUPLICATE_CONCURRENCY_ROLLBACK_PASS**
- Immutable 87 source ledger and **DISPOSABLE_PG18_DESTROYED**.

Test uses genuinely authenticated Fastify endpoints, original React in Chromium and disposable PostgreSQL18, not a simulated receipt in the browser test case. However both runs exercised **87 registered plus 110 QA-only unnumbered overlay** rehearsal; they are not a complete independent 87+144 proposed forward / 231 migration final certification.

**Separately observed:** The previously attempted 231 frozen `G16_WARRANTY_SESSION_EPOCH_SHIFT` QA case ended without all expected markers and did not pass full finance certification. A leftover labeled test container was verified as orphaned and stopped. This report does **not** turn that incomplete run into PASS.

## Release consequence

Qualified test-only fix may merge to GitHub Main. Mandatory full final integrated independent QA, all-installation history attestation, source-pinned admission of all 144 forward migrations, real Android10/POS58/POS80, production signing and authorized cutover remain HOLD. No customer cash or live production state was touched.
