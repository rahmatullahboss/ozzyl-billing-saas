# A00 — 232 exact original serial return line-boundary negative QA

**Date:** 2026-11-29. **Base Main:** `b39ec52fd58d4910d16d1209732b1c27a38a33cb`.
**Task branch:** `task/a00-g16-232-serial-line-negative-20261129`.
**Scope:** test-only extension to `scripts/agent-a-sealed-sales-pg18-qa.ts`; no runtime, SQL, canonical migration registry, Docker or Production changes.

## New original authenticated negative assertions

Inside the existing original repeated partial intact-pack + loose return test:

1. A sealed-pack receipt is submitted with the **loose-piece invoice line ID**.
2. A reserved loose-serial release is submitted with the **sealed-pack invoice line ID**.
3. A loose-serial release is submitted with a **nonexistent random invoice line ID**.

Each attempt must return a 4xx denial, preserve the stock/serial physical snapshot, and preserve exact pre-attempt `invoice_order_partial_returns`, `refund_records`, `electronics_serial_events`, `stock_movements` and `cogs_stock_events` row counts. The original legitimate concurrent idempotent partial return, serial RETURNED/RESTOCKED/RELEASED events, terminal refund and held-pack open/repack assertions remain unchanged.

## Actual verification

```sh
NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs serial-partial
```

Exit **0**, 38.204 seconds. Markers:

- `A00_G16_232_AUTHENTICATED_EXACT_SERIAL_PARTIAL_PASS`, original authenticated cases: **14**.
- `A00_G16_232_ORIGINAL_EXACT_SERIAL_PARTIAL_REPEATED_REFUND_PASS`.
- `A3_232_SERIAL_PARTIAL_ORIGINAL_AUTHENTICATED_PASS`.
- `AGENT6_G16_230_DISPOSABLE_CLEANUP PASS`.

These three new negative attempts are **inside** an existing original case, not three new suite cases. Original source and schema run in isolated PostgreSQL 18; no Production writes. Test-only source extension was made after the five-agent QA integration to Main.

## Disposition boundary

The negative results strengthen exact original **invoice-line identity** evidence for excluded `serial_p0_g16_exact_partial_return_UNNUMBERED.sql` versus final combined constraints. They do **not** independently certify wrong-shop forged historical events, malformed sealed membership, all same-XID mixed partitions or the full seven-exclusion matrix. Those remain separately reviewable, and 145 proposed SQL are still unadmitted. No blanket SQL semantic equivalence, Android physical acceptance, release signoff or Production deployment is claimed.
