# A00 Agent09-L Loyalty — Safe-OFF Source Integration, 2026-11-13

## Scope and activation
- Source branch `task/agent09-l-loyalty-20261113` integrated non-force in A00 isolated source checkout while preserving Marketing safe-off draft, Storefront, Warranty and G07/G08 inventory.
- Reviewed existing Loyalty patches in `src/app.ts`, existing `src/retail/refund-repository.ts`, customer screens and routes. Loyalty reuses canonical money/invoice/stock/refund transactions; **not a new payment system**.
- Both unnumbered SQL candidates `sql/candidates/agent09l_rewards_unreserved.sql` and `sql/candidates/agent09l_pricing_unreserved.sql` remain unregistered, have NOT been added to `src/migration-manifest.ts`, and did NOT run on production.
- `G11_LOYALTY_SCHEMA_PRESENT`, `G11_LOYALTY_POSTING_ENABLED` and `G11_LOYALTY_MANAGEMENT_ENABLED` all require exact `'true'`; without flags, Loyalty schema reads/posting are disabled. The two migration numbers `071–072` are A00 *provisional reservations only*, cannot be added out-of-order while 070 is unregistered.
- Current safe-off source is **NOT release-qualified real loyalty posting**. Agent09-L must deliver authenticated two-shop invoice/post/void/full-refund HTTP+PG18 and concurrency tests, coupon/discount/restricted role review before activation.

## Actual combined evidence
- Source focused G11 Loyalty + Marketing routes/contracts: **40/40 PASS**; TypeScript and production build **PASS**; Coupon 065/CP80 immutable lineage **16/16 PASS**.
- Isolated ephemeral `postgres:18`, Docker name `ozzyl-agent09l-pg18-a00qa`, database `ozzyl_agent09l_a00qa`: A00 reviewed and applied **65 canonical migrations** plus two **unregistered candidate SQLs** plus a synthetic two-shop fixture; no live data or persistent file touched. Both real PG18 suites PASS: 14/14 tenant-RLS, ledger and concurrent-redemption tests; 6/6 expiry/refund/reversal/wholesale snapshot tests. Container stopped.
- Isolated Playwright Chromium mocked-only browser: viewport widths 390/768/1280 PASS; tier update/quote and nonstackable points discount PASS, but **not** real authenticated API/PG browser UAT.
- After integrating both Marketing and Loyalty, **full six-shard source regression using fresh disposable PG18**: shard 1 143 PASS / 2 SKIP; 2 122 PASS / 4 SKIP; 3 183 PASS / 1 SKIP; 4 151 PASS / 2 SKIP; 5 130 PASS / 4 SKIP; 6 137 PASS / 2 SKIP. Total **881 tests: 866 PASS, 0 FAIL, 15 SKIP**. All six shard runs applied and replayed canonical 65 migrations and local synthetic restore; they explicitly do not validate production R2/private-media archive bytes.
- Marketing safe-off **56/56** focused tests, Marketing 65+candidate actual PG18 writer/tenant QA and Chromium **6/6** PASS in same A00 source before adding Loyalty; source preserved and latest six-shard regression zero FAIL.
- Historical 001–064 SQL unchanged, pinned Coupon 065 unchanged, source manifest still ends at 069.

## Outstanding release blockers
1. Agent09-L real authenticated checkout/void/refund PG18 integration; no reliance on standalone SQL fixtures or mocked browser alone. Need receipt, stock and points in one actual transaction, earliest-expiry FIFO, refund carry debt and coupon nonstacking in two shops.
2. Migration number sequencing: proposed G12 070, Loyalty 071/072, Marketing 073 cannot register prematurely or bypass hardcoded historical SHA checks.
3. Agent12 auth positive/adversarial certification and Agent13 fresh independent encrypted R2 paired DB+private media restore/failback (old CP88 checker still 51-pinned).
4. Exact deployed code SHA, production-size upgrade and rollback, Live billing/coupon/hardware smoke before A00 production GO. All Loyalty and Marketing feature switches stay OFF.
