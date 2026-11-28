# A00 — Agent5 original four G11 suites on proposed 232

**Date:** 2026-11-29 Asia/Dhaka.

**Exact tested clean task SHA:** `f84dd32ca48d6592baf7b39876565e9d4f209e61`, based on remote Main `432daa2de3b150b065089b18c925014e8c1b59ec`.

**Scope:** Four **unchanged original Agent5** business test files, now executing on the full latest 87 registered + 145 proposed **232** PostgreSQL18 review-only schema. No original assertion skipped, no finance/marketing migration or business source changed. The existing 231 mode remains available and was also verified.

## Executed source-pinned original tests

```sh
env A00_G11_INDEPENDENT_232_FOUR=YES NODE_ENV=test \
 node scripts/a00-g11-independent-231-four-original.mjs f84dd32ca48d6592baf7b39876565e9d4f209e61
```

**Exit 0**, 15.156 seconds, `schemaLedger:232`, `sourceSha:f84dd32c...`, **32 PASS / 0 FAIL / 0 SKIP**.

| Original test source | PASS | Focus |
|---|---:|---|
| `tests/g11-loyalty-pg18.test.ts` | 14 | Original loyalty, redemption, tenant scope |
| `tests/g11-loyalty-pg18-finance.test.ts` | 6 | Finance invariants and reconciliation |
| `tests/g11-coupon-eligibility-pg18.test.ts` | 9 | Coupon target eligibility and RBAC |
| `tests/g11-loyalty-owner-dashboard-pg18.test.ts` | 3 | Owner-only reporting readback |

`A00_G11_FROZEN_232_ALL_FOUR_ORIGINAL_SKIPS_PASS` observed, with `financeBusinessRulesModified:false`, `sourceMigrationsModified:false`, `productionDatabaseTouched:false`, `releaseApproved:false` and `externalProviderUsed:false`. Dedicated temporary database/container removed. The inherited cleanup marker contains `231` in its literal name, but the main source-pinned test reports the **232** schema ledger, 145 forward sources and 32 original assertion results; no environment was reused.

The previous mode also ran on the same exact SHA and clean checkout:

```sh
env A00_G11_INDEPENDENT_231_FOUR=YES NODE_ENV=test \
 node scripts/a00-g11-independent-231-four-original.mjs f84dd32ca48d6592baf7b39876565e9d4f209e61
```

**Exit 0**, 14.394 seconds: original 14+6+9+3 **32/32 PASS**, schemaLedger 231, no skips, disposable cleanup PASS.

An initial explicit 232-mode invocation before implementation failed with an unsupported-mode assertion (exit 1), then both modes passed after adding the exact forward package and ledger selector. No original test assertions were modified. The exact-SHA/clean-checkout guard is preserved; no CI or production resources used.

## Release boundary

The four scoped G11 original suites do **not** independently certify all V1 Stock/Finance/G16 workflows, do not admit the 145 proposed migrations, and do not substitute for real Android10 device, barcode scanner, POS58/POS80 printer, signed Android distribution, or merchant cash/stock acceptance. No live migration, customer data, provider messaging, deployment or final cutover authorization occurred.
