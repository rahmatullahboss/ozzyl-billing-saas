# Agent E — immutable manufacturer and original acquisition cost (2026-11-22)

Parent 171c17a543106180b06529f77abeeb986c20b927. Fetched main bf792fff7ca4bcc079bc652b1770ef7f2d347340, Agent D 8442424d2d1987726df8cf3edd7b3cb29b19f2e6, Agent A 9ddc5de979025db02fbd0cd9e9f21794eb2193a6, Agent C ed32b9224d7ee820985f43dab53f518fe8575ed5. Fetched but not merged; coordinate shared purchase routes/schema and original financial authority with A00/C/D.

## Implementation
- Forward-only candidate docs/pharmacy/sql/UNNUMBERED_PHARMACY_MANUFACTURER_GRN_COST.sql. Mandatory trimmed manufacturer snapshot on NEW lots after schema admission, immutable thereafter. Historical manufacturer remains null, never fabricated or overwritten from mutable master. Manufacturer is operator-transcribed original package evidence, not independently verified manufacturer master ID.
- Original supplier GRN API and shared Web/Capacitor GRN form use explicit schema capability. Older deployments continue their existing contract; supplied manufacturer is rejected if schema missing instead of silently discarded. New GRNs lacking manufacturer reject before receipt/AP/stock writes.
- Security-invoker view pharmacy_original_grn_cost_evidence joins exact immutable batch RECEIVE event, stock movement and original GRN receipt line, verifying product, quantity, movement before/after. Original integer receipt cost and base quantity retained as exact rational acquisition basis. Original pharmacy receipt line mutation blocked. No independent inventory/finance ledger or money posting. 
- Owner report exposes original manufacturer and exact acquisition basis. New owner-authenticated paginated GET /api/shops/:shopId/pharmacy/invoices/:invoiceId/batch-allocations exposes historical original sale event, batch, original receipt, recorded movement location, quantities sold/returned/remaining and original acquisition basis, even after current invoice status changes. No claim of posted COGS or aggregate gross margin; no existing invoice print template change.

## Actual verification
- Real fresh disposable PG18; 87 numbered migrations and nine candidates applied. Order: post094 custody, exact partial return, G16 location runtime, G16 active immediate sale, G16 original GRN, pharmacy G16 GRN/FEFO, exact transfer, quarantine receipt, manufacturer GRN cost.
- G16 PG18 20/20 PASS, including manufacturer omission rollback, immutable manufacturer/cost, authenticated original batch cost report/invoice allocation and missing invoice denial. Synthetic owner fixture original transfer post tests remain DB-level, not full restricted executor.
- Legacy PG18/Fastify 23/23 PASS, including authenticated new GRN manufacturer required, receipt/replay, return and disposal regressions. Pharmacy source 49/49 PASS; receipt draft 6/6 PASS. npm run build (typecheck, Vite, API): PASS, existing chunk-size and annotation warnings.
- Production unchanged. No activation, no main merge or external regulatory approval. 

## Remaining scope
- Exact original cost allocation into existing COGS ledger needs Agent C original owner admission: do not represent the full receipt cost per event as sale cost, or sum repeated acquisition bases. Need certified rounding, partial disposal/return/shortage reversals and original physical COGS policy. 
- Historical invoice batch allocation UI/print and device acceptance still pending; report API implemented. Historical missing manufacturer is intentionally unknown. Existing OTC and independently approved operator restrictions unchanged.
- G16 reservation/delivery/cancel, location loss/shortage and disposal, inspected release, G16 partial/full returns/AP settlement, multi-lot transfer and packs, historical opening and full authenticated transfer command workflow remain unadmitted. No release readiness claim.
