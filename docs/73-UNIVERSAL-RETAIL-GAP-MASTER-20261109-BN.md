# Ozzyl POS — Universal Retail Gap Master Backlog & Delivery Contract
**Date:** 2026-11-09 · **Reviewed source:** `origin/main@873216da5dbae58c89f44278bcaa1c7cfc3342ff` · **Task branch:** `task/retail-gaps-master-p0-20261109`
**Owner request:** Standard retail/shop daily operations-এর সব শনাক্ত ঘাটতি নথিভুক্ত করে বাস্তব implementation শুরু করা।
**Truth rule:** Implemented / in task branch / QA passed / main merged / production deployed — আলাদা প্রমাণ ছাড়া একটার সমার্থক আরেকটা নয়। এই নথি নিজে feature activation নয়।

## 0. বর্তমান system baseline (source-backed)
- **LIVE baseline:** signup, OWNER/CASHIER and server RBAC, fast full-paid billing, manual cash/mobile/bank record, discounts, product catalog/category/photo/SKU, barcodes/receipts, optional quantity-tracked stock (PCS, KG, G, L, ML, M, CM), exact transactional stock decrement, low-stock and DAMAGE, owner adjustments, customer directory/history, owner expense categories/payments, due/partial collection, reservation/delivery, owner-return/refund flows, cashflow and current-cost valuation, reports/export and backup/restore.
- **Not equivalent to:** supplier purchasing, true perpetual inventory valuation/COGS, daily cash reconciliation, verified external payment settlement, VAT/EFD/SDC fiscal compliance.
- **Device UAT:** barcode scanner, thermal paper/Bengali fonts, cutter, Bluetooth/USB and weighing machine still device-specific acceptance. Report a simulation separately from real device.
- **Known observed limitations:** CSV importer ignores unit_code and accepts only integer initial_stock; hold drafts only in current browser tab, max 5, not server-saved; all new invoices require named/mobile customer; production tax activation is hard-disabled; price/quantity in mixed units must never be blindly summed.

## 1. Gap register (source baseline 2026-11-09)
| ID | Priority | Domain and acceptance outcome | Status at baseline | Order |
|---|---|---|---|---|
| G01 | P0 | Supplier register, purchase order/draft, goods receipt, returns, payable/partial supplier settlement; atomic stock purchase movement + idempotency + owner audit | OPEN | 2 |
| G02 | P0 | Buying pack/carton/dozen at factor; selling loose/piece/weight from **same** base-unit stock, explicit immutable UOM factor and no cross-dimension conversion | OPEN | 3 |
| G03 | P0 | Cash shift opening float, sales/refunds/paid outs, physical count and mismatch close; actor-scoped, locked evidence, NO fabricated bank settlement | OPEN | 4 |
| G04 | P0 | Optional walk-in sale; no fake customer/phone, no joining unrelated anonymous histories, owner-selectable policy; due, delivery & refund require real identity | OPEN | 5 |
| G05 | P0 | CSV unit_code, exact decimal initial stock, owner-only atomic import and unit-aware listing; legacy CSV still works | **Implementation started in current task branch** | 1 |
| G06 | P1 | Historical purchase lot cost + COGS/returns and true gross margin; net profit only once expenses/provider settlement reconcile | OPEN | 6 |
| G07 | P1 | Cycle counts, variance approval and shrinkage, stock ledger audit, concurrent stock count guard | OPEN | 7 |
| G08 | P1 | Product variants (size/color); stock by SKU variant; barcode and return support | OPEN | 8 |
| G09 | P1 | Batch/lot, expiry/FEFO and expiration hold; pharmacy/food-specific fields and access | OPEN | 9 |
| G10 | P1 | Actual item exchange, price difference and original-return snapshot, one atomic compensating transaction | OPEN | 10 |
| G11 | P1 (M0/P0 preconditions) | Optional Customer Marketing & Loyalty: seasonal/new-product campaigns, official WhatsApp/SMS messaging with verified consent, coupon issuance/redemption, wholesale tiers, points/membership/referral, automation and outcome analytics; **15 tracked slices** | PARTIAL: RI-03 Owner-only read-only Customer Intelligence LIVE; RI-07 consent schema draft/QA and G11-04 pure quote NOT LIVE; no campaign or redemption | 11 |
| G12 | P1 | Persistent multi-device draft cart; expiration, ownership, price and stock revalidation; draft is NOT payment/reservation | OPEN | 12 |
| G13 | P1 | Integrated payment settlement/import and payout reconciliation for supported providers; no false verification | OPEN | 13 |
| G14 | P1 | Dashboard: fast/slow moving, dead stock, contribution margin, reorder suggestions; only evidence-backed unit-costs | PARTIAL (simple sales/stock analytics) | 14 |
| G15 | P2 | Offline queue + idempotent sync, conflict and out-of-stock resolution; no fake success while offline | OPEN | 15 |
| G16 | P2 | Multi-branch, warehouse, inter-branch transfers, proper branch/tenant boundaries and audit | OPEN | 16 |
| G17 | P2 | Hardware: scale capture/variable-weight GS1 barcode/receipt/cash drawer; real Bengali thermal UAT | PARTIAL (printer/barcode software) | 17 |
| G18 | Conditional | Fashion/footwear, electronics IMEI/warranty, restaurant KOT, pharmacy DGDA-compliant workflows; separate vertical acceptance | OPEN | 18 |
| G19 | Regulatory | VAT/NBR fiscal requirements, EFD/SDC/PKI authority and government certification/partner integration | Production activation deliberately OFF | separate |
| G20 | Ops | Recovery/PITR, DB backup and media pairing, on-call monitoring and capacity; F2/F3/F5/F6/F7/F8/F9 | PARTIAL | concurrent |

**Do not promise** regulated pharmacy, certified tax invoice, online payment success, universal offline/scale support or historical net-profit before dedicated releases.

## 2. G01: Supplier -> Purchase -> Receiving -> AP acceptance
1. Owner creates per-shop suppliers (name, contact, status, optional tax information); protected `shop_id` and full create/update audit. Cashiers cannot read cost/purchase/AP by default.
2. Owner creates DRAFT purchase with supplier, line SKU/product, **buying unit + factor**, ordered quantity, exact negotiated cost in poisha, optional delivery fees/discounts (explicit allocation policy). Saved draft does **not** change stock or expense.
3. Receiving is a single idempotent transaction: scope/role/subscription recheck, PO lock, canonical product locks, validate outstanding quantity/quality, post purchase receipt snapshot, `stock_movements` PURCHASE event, add base units exactly once, update received-to-date; untracked product policy explicit. No negative/overflow; no doubles under concurrent operator attempts.
4. Supplier AP is **separate** from management expense: purchase payable created from accepted receipt, with partial/manual settlement records; should not double-book existing Expense and expense reports. Each payment has actor, date, method and immutable evidence. No automatic bank balance claim.
5. Purchase return/damage is a later compensating event, not delete/edit of original receipt; refund/reversal reconciliation and immutable source cost.
6. QA: two shops isolation/forced RLS, supplier forged cross-tenant ID blocked, cashier 403, same-key replay, same-key-different-payload 409, concurrent receiving, over-receipt denied, exhausted stock sales, reserved stock unchanged, restoration tests with real backup copy.

## 3. G02: Buying pack vs selling unit contract
- Product keeps ONE canonical physical stock in base PCS / gram / ml / mm. Buying UOM contains a fixed **positive rational conversion factor** to compatible base unit (e.g. 1 carton = 12 PCS; buying 10 cartons yields 120 PCS).
- Carton size can vary by supplier/lot; snapshot factor per purchase line, not inferred from current product. Sales/returns continue to refer to their historical unit snapshot.
- Packed branded bottle vs loose liquid are **not automatically interchangeable** unless explicitly authorized conversion/assembly (consumes input stock, produces output stock with yield and loss audit).
- Overflows, fractional-piece/gram and rounding fail closed. Test 10x12, 3 cartons + 5 pcs sold = 79 pcs on hand; weight 5kg -> four sales -> 3.2kg.

## 4. G03/G04 cash and walk-in policy
- Cash shift open float + cashier assignment + cash collection + manually recorded refunds + cash-out + expected count + counted close; each counted deviation requires explanation. Card/bank/mobile transactions **not cash** merely because manually recorded.
- Shift close must not mutate original invoices/payments; reconcile ledger rather than overwriting. A returned/voided event posted after shift close becomes current event with cross-day trace.
- OWNER can configure walk-in for **fully-paid, take-now checkout only**; no fake `017...` phone, no reuse of an anonymous customer row, no credit/deferred delivery/marketing consent without real identity. Preserve historical invoices unchanged and default original mandatory policy until verified migration.

## 5. G05 weighted CSV: first coding slice
**Data:** optional `unit_code` (PCS|KG|G|L|ML|M|CM, default PCS); `initial_stock` is exact quantity **in the sale unit** (e.g. KG 5.500). Price and cost are per sale unit. All stock mutations use integer base units.
**Compatibility:** old CSV missing `unit_code` remains valid and behaves as PCS; legacy API `initialStockPieces` remains supported. API `unitCode` is optional/default PCS; server accepts only safe integer base units, no unsupported units. No data migration needed (029 already deployed).
**Validation:** fractional PCS/G/ML cannot produce sub-base units; max 1e9 base units, no JS floats; atomic batch max 250, protected idempotency, duplicate SKU and invalid category rejection; form/UI preview shows unit.
**Evidence:** unit/CSV/schema tests + PostgreSQL API import, owner/cashier tenant/RLS, serial regression and relevant browser E2E; never claim actual deployed until gated release.

## 6. Slice delivery sequence and release gates
- **Slice A (this task):** master contract + G05 weighted CSV implementation, tests; branch QA first. No new DB migration required.
- **Slice B:** G01 supplier register & purchase DRAFT (schema, role policy, no stock) then receiving + stock movements + payable (complete transactional testing before enable).
- **Slice C:** G02 unit conversion integrated into receiving and inventory (cannot label carton as measured stock directly).
- **Slice D:** G03 cash shift, G04 walk-in policy and checkout, each as independently verified feature; G06 COGS follows receipt historical costs.
- **P1/P2:** implement behind scope-verified contracts rather than speculative universal toggles.

Every release: local tests, TypeScript/build, relevant browser, fresh/independent PostgreSQL migration on disposable + restored production copy if schema changes, tenant RLS/permissions, encrypted R2 DB+media backup/restore, non-force main merge, live health and financial invariants. Skip != PASS.

## 7. Slice A QA evidence (local only, before release)
- Branch: `task/retail-gaps-master-p0-20261109`; exact commit SHA to be recorded after commit.
- `node --import tsx --test tests/catalog-import-csv.test.ts`: **9/9 PASS** including 5.500 KG → 5500 grams, G/ML precision validation and legacy CSV compatibility.
- `node --import tsx scripts/verify-weighted-stock-qa.mjs`: **175/182 PASS, 0 FAIL, 7 SKIP** full serial regression (document skip, not pass), **14/14** weighted stock PASS, **1/1** weighted merchant Chrome PASS; two disposable PG schemas migrate twice and are dropped afterward. Native catalog-import API integration is included in full serial tests (no production write).
- `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=19 OZZYL_E2E_END_BATCH=19 npx tsx scripts/verify-pos-isolated-release.ts`: **PASS** new weighted CSV merchant Chrome E2E.
- `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=3 OZZYL_E2E_END_BATCH=3 npx tsx scripts/verify-pos-isolated-release.ts`: **PASS** legacy CSV browser.
- `npm run typecheck` and `npm run build`: **PASS**.
- No supplier purchase / packing / cash shift code is implemented by Slice A. Merge/deploy status pending separate certification.

## 8. G11 expansion — Customer Marketing & Loyalty (2026-11-10)

**Plan update:** G11 remains an *optional, per-shop* module, not a dependency of Main Billing. Detailed 15-slice acceptance, implementation waves M0–M5 and security tests: [G11 implementation gap contract](86-G11-CUSTOMER-MARKETING-LOYALTY-GAP-IMPLEMENTATION-20261110-BN.md). This addendum does **not** activate SMS, WhatsApp, coupons or Loyalty.

The owner-requested capabilities now explicitly tracked:
- **Broadcast/new product/season offer:** Owner campaign builder, product photo/details, coupon code and time window, preview/schedule and official WhatsApp/SMS providers (G11-05–09, 13). “All customers” means only **channel-and-purpose-consented, eligible, non-suppressed recipients**.
- **Coupon engine:** shop-scoped code/percentage/amount, product/category/season eligibility, expiry, min bill, max/per-customer uses; atomic invoice discount and return/void reversal; configurable stacking with normal bargaining (G11-03–04).
- **Customer Loyalty & Membership:** purchase points, redemption/expiry/reversal; store customer Silver/Gold/VIP, referrals and negotiated wholesale tiers—not shop SaaS subscription (G11-10–12, 15).
- **Customer segments/measurement:** repeat, one-time, top and inactive groups, send history/delivery/failed/provider cost and actual coupon conversion; no invented engagement (G11-01, 06, 14).
- **Consent/privacy:** separate WhatsApp/SMS/EMAIL affirmative consent, revocation, unsubscribe/STOP, account-verified source, quiet hours, frequency/cost caps and audit (G11-02, 09).

**Evidence at this addendum:** Existing customer CRUD + purchase history + manual billing discount are LIVE. RI-03 Customer Intelligence is now LIVE as Owner-only read-only analysis from image ri02-ri03-e965e93. RI-07 consent is developer-tested *unregistered core* with no SQL events or sender. G11-04 pure coupon quote is independently 16/16 tested at task/g11-coupon-quote-contract-20261110; NO schema/redemption/checkout. Official WA/SMS gateway, coupon checkout, loyalty, customer membership, referral, automated campaigns and their delivery evidence have NOT been implemented/deployed.

**Current G11 2026-11-10 count:** **1/15 feature LIVE** (G11-01 read-only segmentation); **2/15 partial code/QA NOT LIVE** (RI-07 consent and G11-04 quote-only); **12/15 not started**. Coupon *redemption* remains NOT started. The P0 prerequisites are verified consent and customer segments; there is **no outbound message** before both sender compliance and recipient eligibility pass.

## 9. Current full gap progress audit (2026-11-10)

The table in Section 1 is an **immutable 2026-11-09 baseline**, not a reliable current “OPEN” count. A current software evidence snapshot is maintained in [the updated Gap Checkpoint](78-UNIVERSAL-RETAIL-GAP-CHECKPOINT-20261109-BN.md):

| Bucket (20 parent gaps) | Gap IDs | Count |
|---|---|---:|
| Core software delivered in production; merchant device UAT separate | G01, G03, G04, G05 | **4** |
| Partly live/software ready but broader acceptance open | G02, G11, G14, G17, G20 | **5** |
| Source branch/QA implementation started, **not live** | G06 (RI-05); G11 has separately live RI-03 plus unregistered RI-07 and pure quote work | **1** |
| Open or regulatory activation explicitly OFF | G07, G08, G09, G10, G12, G13, G15, G16, G18, G19 | **10** |
| **Total** | G01–G20 | **20** |

**Interpretation:** 4/20 parent gap groups have their core *software* in production; 16/20 are not fully delivered to their broad contract. This is **not** a 20% effort estimate, nor does it mean the core POS Billing software is only 20% complete. G17 real printer/scanner/cash-drawer UAT is owned separately by the merchant owner. G19 certified fiscal integration stays OFF pending verified authority.

Do not backdate this 2026-11-10 evidence into the original baseline; subsequent Agent branches need independent A00 review and latest-main verification before live claims.

## 10. References for later implementation checks
- Ozzyl: `README.md`, `docs/50-ENGINEERING-GUARDRAILS-BN.md`, `docs/02-ARCHITECTURE-ADR.md`, `docs/03-DATABASE-TENANCY.md`, `docs/72-MEASURED-QUANTITY-INVENTORY-20261109-BN.md`, actual `sql/` and source.
- Public product benchmarks: Shopify POS purchase orders / inventory, Square for Retail inventory, Lightspeed Retail stock, Loyverse POS inventory. Compare workflows, not UI brand copying.
- For Bangladesh: NBR VAT/EFD/SDC regulations and DGDA pharmacy guidance require current **official** re-verification before activation.

**2026-11-10 latest release correction:** RI-02 Product Intelligence and RI-03 Customer Intelligence are now deployed (image `ri02-ri03-e965e93`, health PASS, both anonymous report endpoints 401), and the G11-01 segmentation foundation is LIVE. Neither G11-02 consent nor G11-04 coupon redemption is live; RI-07 PostgreSQL schema is currently only an unnumbered disposable-PG18-tested candidate (15/15 focused tests, 1 Chrome UI PASS). Parent status totals: **4 core-software LIVE, 5 PARTIAL, 1 CODE-only, 10 OPEN/OFF**, total 20. Marketing sending remains disabled by design.
