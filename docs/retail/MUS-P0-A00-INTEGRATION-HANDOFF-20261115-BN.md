# Multi-Unit Selling P0 — independent integration handoff (15 Nov 2026)

**Status:** tested candidate implementation, **not merged or deployed**; preserve A00 freeze (source of truth) and existing live 72-migration SQL. Worktree `/data/pos/ozzyl-multi-uom-20261115`, branch `feature/ozzyl-multi-uom-selling-20261115`. Includes reconciled A00 foundation `e08dbd2` ancestry, no REA/Gemini/Codex config removed.

## Proven runtime features in candidate
- Catalog Owner add/change/disable unit-specific Piece/Pack/Strip/Box/Carton/Dozen/Set etc. Any unit factor in canonical smallest base units; separate retail/Owner-only wholesale integer-poisha prices, Code128 U-code. Default/base product sale unchanged, no extra stock balance.
- Existing billing POST uses server-authoritative active unit identity and price/factor under current shop row+membership lock, immutable invoice line pack factor + original base movement, normal payments/discount handling, idempotency replay; wholesale price is Owner-only and cannot stack with other discount/loyalty.
- Web counter UOM selector; hardware/Android and desktop barcode resolution and same stock deduction; invoice/thermal print labels; owner settings.
- F5/RI06 margin checked against *original* physical base movement for pack lines; void/full refund use original movement. Credit/partial delivery/Hold paths explicitly fail closed until full pack snapshot propagation.

## Local exact evidence
- `npx tsc --noEmit` PASS (after merging latest A00 pure foundation).
- `node --import tsx --test tests/selling-units.test.ts tests/physical-pack-allocations.test.ts tests/mixed-bundle-quote.test.ts tests/sale-unit-pg.test.ts`: 13 PASS, 1 expected PG opt-in SKIP.
- Local disposable PG18 runner `scripts/verify-sale-unit-disposable-qa.ts`: 73 migrations applied, replay 0, 2/2 tests PASS, no production DB touched. Owner/Cashier/foreign tenant auth; 1 Box+5 PCS exact 17 PCS debit; 17-restock void and full refund; replay idempotency; wholesale Owner-only; scanned U-code and invoice snapshot.
- `node --import tsx --test` exact migration/CP88/G20 source guard matrix: 62/62 PASS; existing retail pack/refund subset: 26 PASS, 5 expected opt-in SKIP. All tests were targeted; no full 40k-suite or manual backup run.

## Mandatory A00 contract reconciliation — DO NOT CHERRY-PICK BLINDLY
The independently authored P0 candidate predates reading the separate A00 master contract and **does not fully conform** with `docs/commerce/MUS-A00-API-OWNERSHIP-MIGRATION-FREEZE-20261115.md`:

1. A00 reserves **087 for profile/price history** and **088 for invoice snapshots**, while candidate currently places both in `sql/087_product_sale_units.sql`. Must split into additive 087/088 under A00 control; inspect real production ledger first; never rewrite an applied SQL checksum.
2. Candidate wire currently returns safe JS integer numeric factors/minor prices, while MUS frozen v1 chooses **canonical decimal strings**, versioned unit ID, code, mandatory legacy-default profile, optional parent unit, wholesale minimum and immutable price history. Adapt server+Web together to frozen schema rather than weakening the frozen contract.
3. No custom client price is authoritative at post (candidate checks equality under lock); A00 frozen selector/quote requires selection-only and authoritative server quote. Reuse validated stock-snapshot/price guard logic within approved MUS-02A implementation.
4. Only Owner wholesale is supported in candidate; frozen wholesale threshold and cashier permission matrix need exact authorization tests. Cross-shop barcode uniqueness among aliases and selling units requires one authoritative namespace guard.
5. Complete pack-state OPEN/REPACK, full component bundle, tiered pricing, weighted scale PLU, pharmacy lot FEFO and credit/delivery/partial-return/supplier harmonization are **NOT** delivered by candidate; A00 MUS-03/MUS-04 need implementation. P0 alone must not be described as “all selling modes complete.”
6. Existing logged historical 72-migration backup source evidence is **not** a 73/74/90 final-release restore certificate. Automatic backup still runs independently; there is **no development backup gate**. Before production cutover, use relevant existing scheduled R2 + exact final source restore evidence and approve focused PG/browser security tests.

## A00 suggested ownership routing
- MUS-01: adapt Catalog API from `src/retail/sale-unit-routes.ts`, `web/retail/SaleUnitManager.tsx`, `sql/087` proposal to v1 versioned strings and immutable price history.
- MUS-02A: adapt atomic stock base unit override, invoice snapshot, RI06 margin, full refund/void tests; coordinate new `088` with A00.
- MUS-02B: reuse tested independent scanner/barcode/receipt/cart selector + protection in `web/main.tsx`, `web/BillingWorkspace.tsx`, `web/thermal-receipt.ts`.
- MUS-03/04: source-independent pack/bundle/scale/pharmacy modules currently only pure foundations; do not pretend P1/P2 runtime is ready.
- MUS-QA: reuse disposable test cases under independently verified exact combined Git SHA and add live optional physical/Android printer acceptance. Leave current production untouched until final gates.
