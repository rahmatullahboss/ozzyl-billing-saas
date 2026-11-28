# A00 — Original funded Finance/Warranty transaction safety on proposed numbered 232

**Date:** 2026-11-29 Asia/Dhaka. **Base GitHub Main:** `87509e92789e4e2e602da2e5cf757b87e9ee484e`. **Repo:** `rahmatullahboss/ozzyl-billing-saas`. Only QA source wrapper adaptation, no original Finance/G16 app writer, registered SQL, 145 review-only SQL source, Production data or code deployment mutated.

## Finance original source: full proposed 232 (87 registered + 145 unadmitted)

Extended `scripts/a00-v1-230-finance-original-qa.mjs` with strict new `A00_V1_232_FINANCE_BUSINESS_QA=YES` mode. The original `agent6-warranty-222-adapter.mjs`, `agent6-positive-salvage-222-qa.mjs` and actual `agent6-final-migrator-pg18-qa.mjs` original business branches remained intact; only disposable stage package `a00-g11-owner-232-review-package.mjs` and literal expected ledger count were adapted in temporary copies. Real canonical migrator, original authenticated Chromium/Fastify PostgreSQL tests, original Finance/Warranty/MUS/COGS invariants and browser assertions run unchanged. This also repaired a stale wrapper anchor that had predated introduction of the 231/232 populated migration modes.

Initial explicit 232 invocation before adaptation: **exit 1** (unsupported mode). Following implementation:

```sh
env A00_V1_232_FINANCE_BUSINESS_QA=YES NODE_ENV=test node scripts/a00-v1-230-finance-original-qa.mjs
```

**Exit 0, 90.774 seconds.** Original receipts:
- `AGENT6_CANONICAL_UPGRADE_REPLAY_PASS`: 72 original installed + 160 forwards => **232**, replay applies 0 and skips 232.
- `AGENT6_NUMBERED_232_COGS_SALVAGE_SCHEMA_AND_CLASSIFIER_PASS`: original COGS source predicate exercised in final native PG18.
- `AGENT6_NUMBERED_232_COGS_RESTRICTED_APP_AND_MIGRATION_DENIAL_PASS`: generic app cannot read migration ledger or escalate to cash authority.
- `A00_NUMBERED_232_AUTHENTICATED_CASH_AND_ZERO_BACKED_PASS`: authenticated source-backed CASH original positive / zero-backed real browser evidence.
- `A00_NUMBERED_232_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS`: all six original funded/zero-backed Warranty scenarios and replay.
- `AGENT6_222_POSITIVE_PERSISTED_SALVAGE_PG18_PASS`: inherited marker name only; actual QA source proves ledger **232** and persisted original COGS provenance.
- `A00_V1_232_FULL_AUTHENTICATED_FINANCE_SALVAGE_PASS`, and disposal cleanup.

## Adversarial final 232 claim-bound refund guard, not selector-only inference

The independent read-only Finance code audit raised a possible issue at `sql/candidates/agent6_g16_manual_partial_refund_select_successor_UNNUMBERED.sql:86-95`: the selected ordinary CASH/MANUAL_BANK/MANUAL_MOBILE path does not textually require `warranty_exchange_claim_id IS NULL`. The final transaction has independent privileged refund-allocation deferred guard and same-XID G10/payout evidence. It is invalid to infer actual financial privilege bypass solely from this selector text.

Extended **existing original** `scripts/a00-v1-231-warranty-deferred-adversarial-qa.mjs` with explicit `A00_G16_DEFERRED_ORIGINAL_232_QA=YES` mode, preserving its actual original funded source positive assertions and fault injection, and selecting the same new 232 review-only disposable stage. It injects real forbidden direct `refund_records` attempts as ordinary shop-scoped app role for **CASH, MANUAL_BANK, MANUAL_MOBILE, EXCHANGE_CREDIT**, then checks complete money/stock/serial snapshot parity. On a genuine approved claim it stages an authentic **500 CASH + 1500 EXCHANGE_CREDIT** original refund but deliberately omits physical payout and G10 original pairing, immediately executes original deferred guard and demands SQLSTATE **23514** and exact fact rollback; positive original claim 6/6 must subsequently still succeed.

```sh
env A00_G16_DEFERRED_ORIGINAL_232_QA=YES NODE_ENV=test node scripts/a00-v1-231-warranty-deferred-adversarial-qa.mjs
```

**Exit 0, 89.24 seconds.** Original source receipts `A00_232_ORIGINAL_REFUND_DEFERRED_TX_DENIAL_PASS`, `A00_V1_REAL_CLAIM_APPROVED_PAYOUTLESS_AND_APP_G10_FORGERY_DENIED_PASS`, `A00_NUMBERED_232_AUTHENTICATED_CASH_AND_ZERO_BACKED_PASS`, `A00_NUMBERED_232_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS`, `A00_V1_232_FULL_AUTHENTICATED_FINANCE_SALVAGE_PASS`, `A00_232_G16_PROTECTED_REFUND_COMMIT_FENCE_ACTUAL_PASS`. Forbidden attempts leave original money/physical evidence unchanged.

**Interpretation:** Under the actually executed final 232 PG18 writer/guard and these four adversarial methods, **no claim-bound refund bypass was reproduced**. This closes the reviewer’s *specific* concern about privilege and payout-less bypass for the tested paths. It does not prove all possible counterfeit app sessions, all return variants, or independent whole-V1 certification.

## Backward-compatible 231 acceptance

To avoid breaking the original test route, the existing `A00_V1_230_FINANCE_BUSINESS_QA=YES A00_V1_G11_NUMBERED_231_QA=YES A00_FINANCE_236_REAL_NEGATIVE_QA=YES` mode was also executed against the same test-only wrapper after the changes:

**Exit 0, 89.772 seconds**: original six funded Warranty/CASH cases PASS; 72→231 migration, original COGS, generic app role denial, claim approved without payout and forged G10 denial, no replay modifications and disposable cleanup PASS.

All tests use standalone disposable Docker PostgreSQL18 bound only to localhost and synthetic users/invoices. No Production SQL, live stock/money, actual bank transfer, external SMS, merchant hardware, or release approval.

**Release boundary:** The 145 forward migrations remain `ADMISSION_HOLD` and `productionSqlAuthorized:false` in the current owner-attested offline lineage. Independent full V1 Agent5 acceptance (not just these original scenarios), real merchant Android 10 scanner/POS58/POS80 tests, and qualified cutover remain distinct. **This is a Finance security evidence advancement, NOT Production-ready admission.**
