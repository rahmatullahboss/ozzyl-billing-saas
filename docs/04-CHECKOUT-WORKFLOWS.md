# 04 — Core billing workflow with no inventory
## A. Cashier's 1-minute flow
1. Login and choose assigned shop (one shop initially).
2. Input description for each bill line (e.g. 'পণ্য ১'), quantity default 1, unit price in ৳.
3. See live estimate, optional enabled discount; select cash or manually-recorded mobile/bank payment, fully-paid only.
4. Press Confirm. UI sends one Idempotency-Key and shows 'Processing' until posted or safe retry. API re-computes line totals, writes complete committed invoice and payment in transaction.
5. Receipt view shows printed details; browser Print 58mm/80mm/A4. If printer fails, reprint same committed receipt without new sale.
No product lookup, quantity-in-stock check, purchase/reagent, barcode, shift approval or supplier needed.

## B. Staff's limited today view
Scoped to the authenticated cashier_user_id AND the shop's current Asia/Dhaka date:
- Own count of posted bills, own net billed amount after voids, own collected amount; own bill list/receipt reprint.
- No other employee names, totals, shop lifetime revenue, previous days/months, exports, customer database or profit.
- Owner may toggle an **explicit optional** TODAY SHOP AGGREGATE permission, default false; even then no historic report or date-range API.
- Server must enforce these conditions on GET; frontend hidden links alone are insufficient.

## C. Owner reports
Dashboard: TODAY (shop-wide count and collected), selected date range (gross, net after void, amounts by tender method), by-cashier report, invoice drill-down and CSV export, voids audit. Totals grouped by shop timezone; use consistent inclusive/exclusive query ranges. Do not call revenue 'net profit'.

## D. Owner correction
Cashier mistakes: before commit edit cart; after commit cashier cannot edit invoice. Owner opens invoice, supplies reason and voids. Issue a new corrected bill, link to voided original; reports subtract void once and retain history. Optional cashier 'request void' later.

## E. SaaS / authentication failures
If expired entitlement: reject new posting server-side; allow owner renewal and safe read/export as policy. If staff disabled: refuse post/read, revoke sessions. If request times out after commit: retry SAME key and fetch prior result. If browser loses connection before commit: preserve draft in memory, do not assume paid. If printed twice: no duplicate invoice.

## F. Fully-paid invariant
sum(payment amounts) == invoice.total_minor. For manual mobile/bank, 'recorded' is not verified bank settlement. No customer debt ledger in V1. Future due payments require explicit receivables design and tests.

## G. Minimal accounting semantics
'Sales total' (net posted bills), 'money recorded as collected' (by tender), 'void adjustments' and 'cash collected' are tracked. No cost, expense, VAT compliance, receivable aging, bank clearing, COGS or actual profit calculation. Put these limitations visibly in reports.

## H. Two terminals
Two cashiers can post simultaneously. Unique number per shop with DB serial allocation. Bill may not be returned twice due to idempotency. No inventory locking is required.
