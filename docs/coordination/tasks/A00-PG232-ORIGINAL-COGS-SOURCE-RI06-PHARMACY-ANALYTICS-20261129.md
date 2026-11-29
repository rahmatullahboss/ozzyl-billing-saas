# A00 — Original GRN/PO acquisition-cost consistency across RI06, Pharmacy lot, inventory coverage and immediate refund

**Date:** 2026-11-29. Repository: `rahmatullahboss/ozzyl-billing-saas`. Base verified remote Main `2a1d734fe9581fde9d54c8a7f38cda6b80ed4d87`. Task branch `task/a00-pg232-cogs-margin-source-parity-20261129`. No SQL source, migration, historical receipt, checksum, runtime finance/stock posting writer, owner config or production credential changes.

## Original authenticated fail-first evidence

A00 used the authentic `scripts/a00-g16-pharmacy-location-http-qa.ts` Fastify/PG18 source-owned workflow through the **exact original 87+145 review-only SQL catalog** (not an arbitrary SQL table mock). Three genuine original PO/GRN/batch/stock movement transactions, one original authenticated Pharmacy sale, same-key replay, tenant/role denial, valid original acquisition **500 minor** and independently posted WAC **543 minor** were constructed and verified.

A disposable owner-only SQL transaction then changed the historical original PO `unit_cost_minor` and `line_total_minor` together, preserving its own CHECK while contradicting the immutable original GRN. The physical COGS proof was correctly `UNKNOWN_SOURCE_LINK` after `2a1d734f`; however the actual RI06 invoice readback incorrectly returned `KNOWN`, even with one false original purchase source among valid other original GRNs:

```text
NODE_ENV=test A00_G16_232_PHARMACY_ORIGINAL_COST_QA=YES \
 A00_GRN_ORIGINAL_PO_COGS_READ_QA=YES \
 A00_GRN_MARGIN_CROSS_REPORT_QA=YES \
 node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs
Original authenticated 232 FAIL: RI06 original finance margin cannot verify a forged original PO acquisition price
actual: KNOWN; expected: not KNOWN
```

This was a real business-report integrity defect, not a synthetic source detector.

## Actual source changes

- New `src/retail/original-cogs-source-proof.ts` contains deterministic original COGS source predicate `originalCogsSourceProofSql` with source-owned static aliases only, original opening identity/time OR exact original tenant/order/product/GRN pack/acquisition-cost/PURCHASE movement/valuation-version evidence, and bounded 1–500 JSONB reference validation. A non-array corrupt source cannot raise jsonb_array_length errors; it fails closed.
- `src/retail/ri06-verified-margin-service.ts`: invoice SALE/RETURN COGS event now carries a real PostgreSQL `source_verified` result; original source-readable fields alone are not proof. Even one drifted source makes the affected invoice margin `UNKNOWN` and the complete margin unavailable; source-identical good invoice positive remains `KNOWN`. Per-line over-recovery, money, discounts, tax and idempotency logic unchanged.
- `src/retail/ri06-immediate-refund-margin.ts`: original exact full immediate refund certification shares the same read-only COGS source predicate. No refund payment/refund event, stock or GL posting changed.
- `src/retail/pharmacy-sale-cost-proof.ts`: original per-lot acquisition must match the exact original PO line/order/product, received packs/base and original unit acquisition minor. Source-drifted lot rational cost and WAC proof become unverified, not backfilled from today's editable catalog or pooled WAC.
- `originalCogsProductHasSourceSql` enforces a real original PURCHASE/PO/GRN/physical movement source and rules out **any invalid PURCHASE** among a product's source events (including when two other original sources remain valid). Used by `src/retail/cogs-evidence-routes.ts` inventory coverage and `src/retail/analytics-service.ts` verified inventory source totals. Old `EXISTS(PURCHASE with any receipt_id)` alone was inadequate to claim source verification.

These are **read-only financial integrity corrections**, not numerical masking: they evaluate original PO, receipt, authoritative physical movement, COGS provenance and valuation versions inside tenant-scoped PostgreSQL transactions.

## Changed-path original receipts

```sh
NODE_ENV=test A00_G16_232_PHARMACY_ORIGINAL_COST_QA=YES \
 A00_GRN_ORIGINAL_PO_COGS_READ_QA=YES \
 A00_GRN_MARGIN_CROSS_REPORT_QA=YES \
 node scripts/a00-v1-231-pharmacy-original-cost-qa.mjs
```

Exit **0**:
- `A00_232_ORIGINAL_GRN_PO_HISTORICAL_PHYSICAL_COST_PARITY_PASS`;
- original Pharmacy **8/8**; original GRN manufacturer, FEFO, 500-vs-543 cost, same-key replay, role/tenant barriers unchanged;
- source-owned audit negative cases explicitly require the new `A00_ORIGINAL_PHARMACY_RI06_LOT_MARGIN_CROSS_REPORT_PARITY_PASS` and prior historical/physical markers;
- unchanged source rows for 17 original Finance/Stock/COGS/Audit tables and 10 actual posted SALE-related tables before/after rolled-back forged historical PO updates;
- real owner-only authenticated coverage API and retail analytics API positive; after price/pack mutation the same original source predicate denies verified product coverage, including the adversarial **1 invalid + 2 valid** receipt case. A transaction rollback restores source proof;
- no Production database, R2, live customer data or cloud CI used.

Additional changed-path tests:
- `NODE_ENV=test A00_G16_231_IMMEDIATE_MIXED_SALVAGE_QA=YES node scripts/a00-v1-231-g16-immediate-mixed-salvage-qa.mjs`: original source-owned immediate mixed/nonstock refund **3/3 PASS**, original money/stock/Serial custody and post-return recovery. This is a 231-numbered **prior catalog** subset, not a standalone 232 final-schema full acceptance.
- `node --import tsx --test --test-concurrency=1 tests/ri06-margin-service-line-reconciliation.test.ts tests/ri06-verified-gross-margin.test.ts tests/ri-exact-source-proof.test.ts`: **36/36 PASS**, including one tampered cost source among genuine others.
- `npm run typecheck` and `npm run build`: **PASS**, only source bundler chunk-size/comment warnings.
- Expanded `node --import tsx --test --test-concurrency=1 tests/ri06-*.test.ts`: **77/77 PASS** after correcting two **synthetic test adapters** that had not supplied the new actual SQL `source_verified` column. Both adapters preserve the original positive/negative source contract; no application trust fallback or SQL permission was relaxed. The first broad run had 3 relevant test failures solely because of those missing adapter columns, and subsequent focused G14 keyset/comparison tests **14/14 PASS**. The separate `tests/retail-analytics.test.ts` R04 environment test could not establish its expected disposable PostgreSQL service on `127.0.0.1:55492` (`ECONNREFUSED`); that is **not a PASS**, not a demonstrated regression in analytics code, and is excluded from this qualified result. Original authenticated Fastify Pharmacy analytics/coverage positive tests and separate real imported-cost negative PG18 transaction remain PASS.

## Seven excluded alternatives and remaining admission

The seven omitted unnumbered SQL alternatives are still **NOT ADMITTED** and not appended. All seven exact source→effective function/trigger catalog identities and scoped original business evidence are preserved in `docs/coordination/tasks/A00-PG232-EXACT-MAIN-SEVEN-SQL-12-AREA-V1-ACCEPTANCE-20261129.md`. This change strengthens the **joint Pharmacy acquisition/supplier-cost and original physical/Nonstock COGS readback** successor coverage; it is not equivalence proof for original malformed imported customer packs or a fully forged trusted same-XID partition.

A2 original independent overall seven-SQL semantic verdict remains **HOLD**; A6 whole-V1 **NO-GO**, pending exact final SHA independent signoff and missing external evidence. Historical source 87, pinned proposal 145, reviewed target 232, actual Production installed 72; original real production-copy 72→232/103 tables/160-step rollback evidence reused unchanged, no new migration/manifest hash. Release flags `productionSqlAuthorized=false` and `releaseReady=false`. Build artifact is **not a released image**.

## Recovery, hardware and Production preservation

Existing encrypted R2 DB/media paired metadata DB 2026-11-29 03:25:02.072 UTC / media 03:25:19.501 UTC **PASS as metadata only**; independent CP88 R2 ciphertext GET, hash/decrypt, isolated PG18 restored-app readback and measured RPO/RTO **not executed** on this CI=1 host. Preserve existing CI guard; owner-controlled authorized non-CI machines previously offline. No real Android 10 ADB device, scanner, POS58/POS80 paper print, signing key custody, or merchant witnessed physical stock evidence. Must not self-mark these gates PASS or perform live SQL/deploy.

Any deployment requires genuine independent A2 seven-SQL full semantic PASS, A6 12-area exact SHA GO, qualified R2 encrypted DB/private-media restore and physical/merchant signoff; standing generic deployment authorization does not replace these. No live synthetic finance/stock writes, provider activation, customer data export, new infrastructure, force push or checksum rewrite.
