# Ozzyl POS — Universal Retail Gap Checkpoint
Date: 2026-11-09 Asia/Dhaka; current observed GitHub production evidence `main@bb937c5`.
Canonical requirements: [73 original gap register](73-UNIVERSAL-RETAIL-GAP-MASTER-20261109-BN.md). This checkpoint supersedes only its timestamped status, not scope.

| Gap | Current state | Next acceptance |
| --- | --- | --- |
| G01 Suppliers/Purchase | **LIVE PHASE I** supplier registry, draft & confirmation; **Phase II/III partial candidate** `task/pos-g01-receiving-phase2-20261109` with PG/browser QA PASS, receipts + payable + manual partial settlement; not live | Supplier physical return + unpaid-credit QA PASS in dependent task branch; paid-refund, full regression and release gates OPEN |
| G02 Buy pack vs stock base unit | Pure conversion exists in main; Phase II integrates into tested candidate | Signed invoice/stock invariant and release |
| G03 Cash Shift/Reconciliation | **Local QA candidate** `task/pos-g03-shift-open-close-20261109`: Open/Close, sourced CASH sale/collection, explicit owner cash in/out, counted variance, UI; 27/27 PG, 6/6 selected browser specs and core build PASS; NOT LIVE | Refund/Expense source attribution, independent finance/security and merchant drawer UAT + full release gates |
| G04 Optional Walk-in Customer | **QA PASSED candidate** on dependent branch `task/pos-g04-owner-walkin-20261109` (OWNER policy OFF by default, no fake identity, immediate fully paid); NOT live | Integrate only after parent migration/complete release and real merchant UAT |
| G05 Weighted CSV import | Code in main and prior local E2E tests; 029 migration present in reported production schema | Live merchant CSV acceptance incl legacy |
| G06 True COGS/margin | OPEN | Source cost lots and returns reconciliation |
| G07 Stock Count/Variance | OPEN | Audit, counted stock locks |
| G08 Product variants | OPEN | Variant SKU, barcode and returns |
| G09 Batch/expiry/FEFO | OPEN | Explicit batch and expiry policy |
| G10 Exchanges | OPEN | Compensating return + new sale atomically |
| G11 Promotion/wholesale/loyalty | OPEN | Consent and abuse-safe pricing |
| G12 Multi-device persistent Hold | OPEN; tab-only Hold active | Durable draft with owner and expiry |
| G13 PSP settlement | OPEN; manual labels NOT provider settlement | Provider statement reconciliation |
| G14 Moving/slow/reorder analytics | PARTIAL | Cost-backed margin and reorder |
| G15 Offline sync | OPEN | Transaction replay/idempotency |
| G16 Multi-branch/warehouse | OPEN | Branch scope and transfer ledger |
| G17 Hardware integration | PARTIAL; receipt/scanner software exists | Real scanner/printer/scale certification |
| G18 Vertical-specific modules | OPEN | Separate official compliance QA |
| G19 VAT/NBR fiscal | ACTIVATION OFF | Regulatory authority verification |
| G20 PITR/RTO/on-call | PARTIAL backup/restore | Live continuity/owner RTO approval |

Priority order after Phase II: G01 payable/settlement → G04 walk-in → G03 cash shift → G06 stock cost/COGS → G07 count → others. No whole-system completion claimed.


---

## 2026-11-10 — A00 Current Software Gap Checkpoint (supersedes dated status, not original requirements)

**Source reconciliation:** main@67e2c54fdd220a6ae2db4358da57bc76821010f0; canonical PostgreSQL migrations 001–039 (35 entries) and prior evidence for production 039 release; RI-02/RI-03 and RI-05/RI-07 task/integration branches reviewed separately. Branch existence does not mean live availability. The hardware owner will independently do printer/scanner/cash-drawer physical tests.

| Gap | Current software status 2026-11-10 | Next step / remaining |
|---|---|---|
| G01 Supplier purchase/receiving/AP/return | **Core LIVE** through 032/033/035/039; 039 paid supplier-return evidence and recorded-only refund | Device/shop acceptance and any additional supplier enhancements separate |
| G02 Buying pack, units | **PARTIAL** base-unit and purchase factor implementation | Full user-facing buying-pack/loose-sale acceptance on real catalog |
| G03 Cash shift/physical refund | **Core LIVE** through 036–038; restricted cash refund executor provisioned | Actual counted drawer, witnessed owner physical payout UAT |
| G04 Optional walk-in | **Core LIVE** through 034, Owner policy | Merchant acceptance of optional mode and restrictions |
| G05 Weighted CSV/unit-aware import | **Core LIVE** with existing measured stock | Merchant CSV real file acceptance and precision |
| G06 True historical COGS/margin | **CODE ONLY / NOT LIVE** RI-05 WAC core | A00 atomic DB/stock/returns integration, report and QA |
| G07 Cycle count/shrinkage | **OPEN** | Variance/stock locks and audit |
| G08 SKU variant | **OPEN** | Size/color variant stock and print |
| G09 Batch/expiry/FEFO | **OPEN** | Batch ledger / vertical policy |
| G10 Atomic exchange | **OPEN** | Original return + replacement / amount delta |
| G11 Promotion / Loyalty / Wholesale | **FOUNDATION IN CODE ONLY / NOT LIVE** RI-03 segmentation candidate + RI-07 unregistered SMS/EMAIL consent core + G11-04 quote-only pure helper (not live) | G11-01–15: verified consent, coupon, official WA/SMS campaign queue, membership/loyalty, automation |
| G12 Durable multi-device cart | **OPEN** | Persistence/expiration/ownership |
| G13 PSP reconciliation | **OPEN** | Authenticated provider settlement reconciliation |
| G14 Product velocity/margin insights | **PARTIAL** existing simple analytics; RI-02 source QA candidate not live | Merge/ship RI-02; G06 historical cost for true profit |
| G15 Offline transactions | **OPEN** | Durable conflict-safe queue and sync |
| G16 Multi-branch/warehouse | **OPEN** | Branch movement and tenant policy |
| G17 Hardware | **PARTIAL** barcode/thermal/label software; source scanner/price refinements | Real POS58/80, 38mm labels, scanning, drawer UAT by owner, Issue #11 |
| G18 Vertical modules | **OPEN** | Fashion/pharmacy/restaurant/electronics separate acceptance |
| G19 Fiscal VAT/NBR | **REGULATORY OFF** | Official rule/authority certification before activation |
| G20 Recovery/PITR/on-call | **PARTIAL** encrypted R2 DB+private-media backup/rehearsal and watchdog live | PITR/RTO drills, on-call continuity and approved recovery objective |

### Quantified release coverage (20 parent gap families)

- **4 core-software LIVE:** G01, G03, G04, G05.
- **4 PARTIAL:** G02, G14, G17, G20.
- **2 CODE/QA ONLY, no live feature:** G06 and G11.
- **10 OPEN/REGULATORY OFF:** G07, G08, G09, G10, G12, G13, G15, G16, G18, G19.
- Total: **20/20 inventoried, only 4/20 fully deployed at the broad parent-gap core-software level**. This does *not* equal a percentage of the main POS product, hours, or effort completed. Device acceptance is a separate user-owned gate.

### G11 sub-gap truth

Per [the new G11 contract](86-G11-CUSTOMER-MARKETING-LOYALTY-GAP-IMPLEMENTATION-20261110-BN.md): **0/15 live**, **3/15 partial branch implementations** (RI-03, RI-07 and G11-04 quote-only pricing; NOT redemption), **12/15 not started**. In particular, **bulk WhatsApp/SMS, approved marketing templates, promo/coupon redemption, loyalty points and membership do not exist as live features yet**. Main Customer Management collects phone/history; phone capture is NOT permission to send promotions.

**A00 next work:** latest-main RI-03 independent read-only integration/review, then RI-07 verified consent storage and revoke; only after that G11 coupon/offer atomic engine, campaign draft/queue and verified official messaging. Keep marketing OFF so a provider/consent failure cannot break Billing. No new SQL migration number before collision/reconciliation with Dealer migration 040–053 candidate.

**Out-of-scope hardware:** user directly owns real scanner, label/thermal printing and cash drawer. Do not block optional marketing code planning on an incomplete device test, but do not claim physical UAT PASS.

**Follow-up 2026-11-10 G11-M1 isolated progress:** [Coupon quote task branch](https://github.com/rahmatullahboss/ozzyl-billing-saas/tree/task/g11-coupon-quote-contract-20261110) now has 16/16 native tests PASS, TypeScript/build PASS; no invoice or database mutation and no main merge. This is *only* a preview calculator. Final promotion/coupon checkout acceptance, consent and all outbound marketing remain OPEN.
