# A00 — exact 232 cross-tenant and mixed partition original denial

Date: 2026-11-29. Base remote Main: `dbbd47644d37e1aeff65651f371303da44a8880d`. Task branch: `task/a00-billing-pg232-cross-tenant-negative-20261129`.

## Changes
**QA-only** extension of `scripts/agent-a-sealed-sales-pg18-qa.ts`. No changes to application, SQL, registered/proposed migration manifests, container images, auth privileges or Production.

1. In original authenticated damaged/returned sealed pack nonstock lifecycle, generate **second synthetic shop, distinct owner and owner membership** with no membership from original merchant. Submit genuine first-merchant RETURNED serial/event through the second shop's Nonstock HOLD endpoint using first merchant's authenticated cookie. Require **HTTP 403** and unchanged original shop money/stock/serial/COGS snapshot. This proves authenticated route tenancy; it does **not** simulate a successfully authenticated foreign actor forging original SQL event rows.
2. In original paid sealed+loose mixed full-return lifecycle, send six forged/incomplete receivedItems variants: missing loose line; repeated sealed pack ID; excess sealed quantity; sealed pack assigned to loose invoice line; loose serial assigned to sealed line; wrong historical serial ID. Require 4xx, and unchanged original physical stock snapshot plus exact `refund_records`, `invoice_payments`, `stock_movements`, `cogs_stock_events`, `electronics_serial_events`, `location_stock_events`, and `electronics_serial_pack_return_inspections` row counts before successful legitimate return.

## Executed local QA
- `NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs nonstock-disposal` — exit **0**; original 14-case authenticated Fastify/PG18 scenario, new second-shop 403 proof, original bad-event/duplicate-disposal tests retained. Receipt: `A3_232_NONSTOCK_DISPOSAL_ORIGINAL_AUTHENTICATED_PASS`.
- `NODE_ENV=test A00_G16_232_FULL_RETURN_QA=YES node scripts/a00-v1-231-g16-full-returns-qa.mjs` — exit **0**; original 11-case sealed/loose/mixed full return and six added negative requests. Receipt: `A00_G16_FULL_232_AUTHENTICATED_SEALED_LOOSE_RETURNS_PASS`, `AGENT6_G16_230_DISPOSABLE_CLEANUP PASS`.

New requests are inside existing original cases; do not inflate original case totals. Relevant app/SQL bytes remain identical to `41c318ade4f84894dd54f41f8f8e325c68b3e2ba`. SQL source alternatives remain excluded and unadmitted.

## Residual independent gates
A2 cannot be self-approved from these A00 tests. Need independent source/fixture review and genuine adversarial SQL checks for foreign-tenant **authenticated actor with a genuine foreign original event**, preexisting malformed/detached pack memberships, direct deferred same-XID incomplete mixed allocation, and ambiguous historical GRN cost. Genuine foreign event SQL-level denial is not established by the route 403 test. A6 whole-V1 and Android merchant physical/signed requirements remain separate. No Production writes.
