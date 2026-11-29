# A00 — PostgreSQL18 original Pharmacy GRN-cost ambiguity attack denial

**Date:** 2026-11-29. **Base GitHub Main:** `43016bed88ab68b2defe50e51af0678c99bb9cd0`.
**Task:** `task/a00-pg232-pharmacy-original-grn-ambiguity-20261129`.
**Scope:** additive QA-only assertions inside source-owned original authenticated `scripts/a00-g16-pharmacy-location-http-qa.ts`. Zero app, SQL, canonical manifest, migration receipt or Production changes.

## Original effective database and exact invariants

Original authenticated Fastify/PG18 fixture creates 3 original supplier GRN batches and verifies `pharmacy_original_grn_cost_evidence` contains **exactly one immutable original acquisition source for each batch**. Expected original source cost totals A-EARLY **300**, A-LATE **1000** (when original cost QA mode is enabled), B-EARLIEST **600**; no recalculation from mutable WAC.

Two adversarial SQL-level source attacks in disposable PG18 under QA owner, without disabling triggers or widening permissions:

1. Rebind A-EARLY's `pharmacy_batches.purchase_receipt_line_id` to the genuine distinct B-EARLIEST original GRN line. Exact **SQLSTATE 23514 / PHARMACY_GRN_BATCH_SOURCE_IMMUTABLE** from historical #093 source guard.
2. Clone A-EARLY as a second distinct batch with unique metadata and **the same genuine original receipt line**. Exact **SQLSTATE 23505 / pharmacy093_source_grn_unique** from historical #093 source-unique index.

Before/after every refused transaction, original per-batch source cardinality/cost (three unique sources), full global/local physical stock, and shop-wide counts of `purchase_receipt_lines`, `pharmacy_batches`, `pharmacy_batch_events`, `stock_movements`, `cogs_stock_events`, `refund_records`, `invoice_payments`, `idempotency_keys` and `audit_events` remain byte-equivalent by typed deep equality. Existing original source also guards direct receipt cost rewrite with `PHARMACY_GRN_COST_SOURCE_IMMUTABLE`.

## Actual targeted local test
```sh
NODE_ENV=test A00_G16_232_PHARMACY_ORIGINAL_COST_QA=YES node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs
```
Exit **0**, ~27.355s, receipt `A00_G16_232_PHARMACY_ORIGINAL_GRN_VS_WAC_PASS`; **8 original authenticated cases** (no inflated count). Actual original GRN acquisition COGS **500 minor** vs posted shop WAC **543 minor**; exact lot/FEFO, tenant/role and once-only original sale readback retained. Disposable PG18 cleanup PASS.

## A2 isolated-checkout and independent scoped source review

Dedicated A2 checkout `/data/pos/a2-independent-final-a1-20261129` was detached at exact `0279ef8da51d631befcb8abf6c487105aacf1712`. The affected original 232-schema Pharmacy authenticated PG18 command was executed there by A00 coordination, exit **0**, ~27.773s, **8/8 original cases** and disposable cleanup PASS. A separately invoked independent A2 read-only source reviewer inspected the changed test and original historical #093 source guard and unique index. **Scoped PASS** for the two exact SQLSTATE denial assertions, original cost-source uniqueness and unchanged money/stock/COGS/audit. **Full A2 seven-alternative admission stays HOLD.** No independent Production or owner certification is implied.

This verifies **new ambiguity creation is fail-closed**, but does **not** prove behavior on an archive containing already-malformed/multi-source legacy GRN rows, historical manual correction of ambiguous cost under mixed supplier returns, or complete seven-SQL semantic equivalence. Current actual Production 72-schema has zero purchase receipt lines and no Pharmacy batch tables; no live customer values inspected. Independent A2 full SQL admission stays HOLD, A6 whole V1 stays NO-GO, no Production migration/deploy.
