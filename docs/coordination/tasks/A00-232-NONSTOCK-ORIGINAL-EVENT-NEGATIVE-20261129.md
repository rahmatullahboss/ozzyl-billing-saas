# A00 — PG232 original nonstock provenance and duplicate denial

**Date:** 2026-11-29. Base GitHub Main `db2f3b4fe0e1e3c0c980c1137b16d1fd7a47c6ad`.
**Branch:** `task/a00-g16-232-nonstock-provenance-negative-20261129`.

## Executed additional negative cases

Extend **existing** original authenticated damaged customer sealed-pack, RETURN_NONSTOCK, quarantine, HOLD, inspection and DISPOSE lifecycle in `scripts/agent-a-sealed-sales-pg18-qa.ts`.

For each of two original returned serial units, attempt HOLD with (a) the other unit's genuine original RETURNED event ID and (b) a nonexistent event UUID. Require an HTTP 4xx, unchanged complete physical stock snapshot, and unchanged count of original `electronics_serial_events`, `stock_movements`, `cogs_stock_events`, `refund_records`.

After successful DISPOSE, retry with a fresh idempotency key. Require HTTP 4xx, no second serial disposition, and exact unchanged stock/accounting/event counts. Normal valid HOLD replay and existing real DISPOSE remain required.

## Actual local QA

```sh
NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs nonstock-disposal
```

**Exit 0; 34.546 seconds.** Original auth/PG18 schema ledger 232 and 14 original cases, preserved:

- `A00_G16_232_AUTHENTICATED_NONSTOCK_DISPOSAL_PASS`
- `A00_G16_232_ORIGINAL_NONSTOCK_DISPOSAL_PASS`
- `A3_232_NONSTOCK_DISPOSAL_ORIGINAL_AUTHENTICATED_PASS`
- `AGENT6_G16_230_DISPOSABLE_CLEANUP PASS`

The new negative attempts are inside an existing case and **not counted** as additional unique suite cases. Actual Fastify + isolated PG18 fixture, synthetic units and money, no Production writes.

## Limitations

Strengthens final-source original return event binding and once-only disposition related to the excluded `serial_p0_g16_nonstock_disposition_UNNUMBERED.sql` and `serial_p0_joint_nonstock_disposition_UNNUMBERED.sql`. Does **not** establish full equivalence of either excluded file, absent historical GRN acquisition cost cases, mixed cross-path commit fence, foreign tenant forged event, or complete 7-row admission. Original 87 and proposed 145 SQL identities unchanged; no release authorization implied.
