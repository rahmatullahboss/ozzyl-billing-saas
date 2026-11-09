# Ozzyl POS — G01/G02 Receiving Quantity & Cost Slice
Date: 2026-11-09. Branch: `task/pos-g01-receiving-arithmetic-20261109`.
Parent: [Universal Retail Gaps](73-UNIVERSAL-RETAIL-GAP-MASTER-20261109-BN.md) and [Supplier/Receiving contract](75-SUPPLIER-PURCHASE-RECEIVING-CONTRACT-20261109-BN.md).

## Implemented in this candidate
- A *pure* receiving quantity planner: reads ordered packages, package-to-base-unit factor, previously received base units, this receipt packages and agreed price.
- Exact bigint pack conversion and refusal of fractional physical units / excess stock / negative or over-limit quantities.
- The delta between cumulative rounded supplier costs, avoiding penny drift across partial receipts.
- Deterministic remaining quantities and complete/partial flag, with 8 local test cases authored.

## Important: NOT live receiving
This helper alone never changes inventory, purchase status, supplier payable, bank or expense. The production purchase feature remains Phase I (Supplier + Draft + Confirm/Cancel). Do not show a Goods Received button until all Phase II transactional controls and browser QA pass.

## Next implementation contract
1. Forward migration after 030: per-shop purchase receipt+lines with composite tenant FKs, immutable PO cost snapshots and unique source movement; update stock movement kind/foreign key and app role grants with FORCE RLS.
2. Owner-only receiving endpoint; lock shop/membership, PO and products; idempotency request hash and row locks, reject overreceipt, status PART_RECEIVED/RECEIVED, atomic base stock update and audit.
3. Owner receiving interface displays ordered, previously received, this delivery and remaining; partial receive supported. No duplicate receipt on retries.
4. Then supplier payable from *accepted* deliveries, manual partial settlement, purchase return events and reports without mixing management expenses or fake bank settlements.
5. Verify two tenants, two concurrent receivers, replay/mismatch, rollback on error, no changed reservation, no negative/overflow, R2 full restore, browser+physical merchant QA.

Industry references: https://squareup.com/help/us/en/article/8258-create-purchase-orders-with-square-for-retail , https://x-series-support.lightspeedhq.com/hc/en-us/articles/25534168876187-Receiving-purchase-orders .

## Release truth
This is a candidate requiring exact branch SHA local build, TypeScript and isolated PostgreSQL/browser integration gates. No main merge/deployment claimed from creating these source files.
