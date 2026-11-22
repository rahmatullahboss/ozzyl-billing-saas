# Agent E — G16 original GRN and immediate location FEFO checkpoint (2026-11-22)

Parent: 05e79e9d9a97b89b7c735a022dea791c7cc4aabe. Fetched current main bf792fff7ca4bcc079bc652b1770ef7f2d347340; Agent A 1d3ac627fa19e96688c045696ccd3d1d09c45fbe, Agent C 7a4bb4d7ad1024ad960bf7863baa9b00c8200d1a, Agent D 8db85184744c81243fcfdbe038a08f6e7e0d86ff. These branches were fetched, not merged; no independent owner approval claimed.

## Delivered
- `docs/pharmacy/sql/UNNUMBERED_PHARMACY_G16_GRN_FEFO.sql`: forward-only original-GRN location evidence view with security-invoker tenant policy. Reuses original pharmacy_batches and original G16 location_stock; no second quantity ledger. Existing pharmacy SALE trigger filters FEFO by exact original location. Reuses canonical GRN and immediate-sale posting functions; requires same-transaction original location event, checks committed lot/location/global parity. Unsupported location events (reservation, transfer, return, adjustments) fail closed; historical unlocated lots are not inferred. Recall at one location does not authorize sales there or prevent an eligible remote location from selling. Existing regulatory/expiry gates retained.
- Owner-only batch API and shared Web/Capacitor UI show original GRN location when proven. Origin is explicitly not asserted to be current location after future transfer.
- No original numbered migration or shared A/C/D posting implementation changed.

## Actual verification
Fresh disposable real PostgreSQL 18 Docker engine, 87 canonical migrations, then in order post094 custody, exact partial return, G16 location runtime, active immediate sale, original GRN, new G16 pharmacy candidate. All six candidates executed transactionally. Native host PG18 not available.
- `scripts/pharmacy-g16-grn-fefo-pg18-qa.mjs`: 10/10 PASS, real restricted application principal canonical functions, synthetic active authority and synthetic medicine/operator approval. Three original GRNs in two branches, identical printed batch labels remain distinct; expired GRN rollback; local FEFO despite earlier remote lot; simultaneous local sales one winner; remote stock does not satisfy local shortfall; recall local denial and remote eligible sale; unsupported reserve/bare location update; forged unmatched event rollback; tenant RLS; authenticated Fastify report.
- `scripts/pharmacy-post094-pg18-qa.mjs`: 23/23 PASS re-run with G16 candidate installed, legacy pharmacy and nonpharmacy regression.
- `npm run typecheck`: PASS.
- Timeouts: shell timeout 600, connector 120-second limit. Dedicated disposable QA, no production data. No hardware/browser/Android runtime acceptance. Direct canonical G16 SQL principal tests are not full Fastify purchase/checkout endpoint acceptance.

## Remaining
A00 must admit migration order and rerun full combined branch. Current candidate is limited to newly proven GRNs and immediate sales; it does not implement historical opening, multi-location splitting/transfer/receipt, reservation/delivery, G16 return/disposal, manufacturer snapshot, pack membership, exact original COGS, or regulatory activation. Existing delegated opening gate remains unchanged. Unsupported location writes are deliberately refused, not completed. Agents A/D/C must reconcile their owners' exact pack/transfer/finance contracts with this candidate. No activation or main merge.
