# A00 — Proposed 231 historical unknown-cost fail-closed QA

**Date:** 2026-11-27. **Repository:** `rahmatullahboss/ozzyl-billing-saas`.
**Source base:** `a423d617aeee7c78f65f6bd187582f48071621f1`.
**Test-only implementation:** `scripts/a00-v1-231-g16-partial-returns-qa.mjs`, isolated task branch `task/a00-g16-231-unknown-historical-cost-20261127`.
**Status:** Focused synthetic PG18 regression PASS; full production historical-cost recovery certification **NOT COMPLETE**.

## Changed and preserved

An opt-in `A00_G16_231_UNKNOWN_HISTORICAL_COST_QA=YES` adapts the existing source-owned authenticated Agent A fixture. It does not replace the original 13-serial GRN/return fixture, mutate source SQL, activate features, alter credentials, or write to an existing database. The original 87 registered migrations and the proposed 144 forward identities to 231 remain unchanged and **not admitted**.

The test models previously existing unpriced physical inventory by inserting a separate, synthetic 5-PCS catalog/location stock count with the disposable fixture's privileged setup **before** the shop's test-only G16 ACTIVE authority row. There is no direct mutation of `cogs_product_valuations`, no fabricated receipt, no disabled trigger and no claimed production opening certification. The synthetic owner then uses original authenticated Fastify `/bills` POST, not a forged valuation or ledger writer.

## Actual results

Run on the clean `a423d617` checkout plus this one test-only local change:

```sh
env A00_G16_231_PAID_MIXED_PARTIAL_QA=YES A00_G16_231_UNKNOWN_HISTORICAL_COST_QA=YES NODE_ENV=test node scripts/a00-v1-231-g16-partial-returns-qa.mjs
```

**EXIT 0 (28.88 seconds)** on genuine disposable PostgreSQL18 after original full proposed 231 migration installation. Verified:
- Authenticated sale of 2 PCS from the 5-PCS pre-existing unpriced stock, with repeat same idempotency key yielding the same invoice ID.
- Original physical/valuation **3 PCS remaining**, `unknown_base=3`, COGS sale `cost_minor=NULL`, `unknown_after=3`, known inventory asset `0`, and a nonempty unknown reason. Never synthesize zero-price COGS or a purchase receipt.
- A single original sale COGS event exists; no duplicate sale from replay.
- Unmodified authenticated paid tracked same-line mixed partial-return source cases **3/3 PASS**, including original refund, physical and serial custody/COGS assertions.
- `A00_G16_231_HISTORICAL_UNKNOWN_COST_NO_FABRICATION_PASS`, `A00_G16_231_AUTHENTICATED_PAID_MIXED_PARTIAL_PASS`, original tracked return receipt PASS and disposable database/container cleanup PASS.
- `node --check scripts/a00-v1-231-g16-partial-returns-qa.mjs` **PASS**; `node --test tests/a00-g16-231-effective-custody-audit.test.mjs` **4/4 PASS**.

Two earlier experimental runs failed before source correction: first the ACTIVE stock mutation fence refused creating a fixture catalog count after activation (`42501`); moving the *synthetic setup* before ACTIVE was necessary. The next test fixture used a display name not matching the original product identity (`409`); the final test uses the actual product name. These were fixture-definition failures, not demonstrated production defects. Both runs destroyed their disposable containers.

## Precise acceptance boundary

This is **not** a rehearsal of any real installed pre-055 migration ledger, not a protected production data repair, and not the original tracked nonstock salvage unknown-cost negative. It proves the exact proposed-231 COGS behavior for an unpriced synthetic historical opening followed by an authenticated original sale. The older `AGENT_A_TRACKED_NONSTOCK_UNKNOWN_COST_QA` explicitly assumes the pre-successor source and remains intentionally disabled on 231; no assertion was weakened.

**Outstanding:** genuine historical installed-ledger/cutover lineage and collision-free SQL admission; missing-cost **tracked salvage** and all seven omitted serial/COGS alternative semantic decisions; final independent frozen SHA acceptance; actual Android10 scanner/printer, signed APK and merchant/operator/provider and protected paired recovery gates. These remain separate. No Main merge, production SQL, backup, feature activation or deployment authorized by this receipt.
