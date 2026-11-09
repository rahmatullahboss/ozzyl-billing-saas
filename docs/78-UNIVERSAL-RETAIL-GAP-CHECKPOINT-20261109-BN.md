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
