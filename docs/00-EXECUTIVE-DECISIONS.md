# 00 — Executive decisions (revised scope)
**Decision:** make a SMALL billing-only multi-tenant SaaS, then expand. V1 is NOT a traditional inventory POS.

## Decisions
1. V1 must issue and persist basic bills. Lines are ad-hoc description, qty, unit price; no SKU or product table requirement. Future optional product_id nullable addition MUST NOT disturb old invoice snapshots.
2. Cashier: create bill, own today summary, own receipts/reprint; NO organization-wide history, financial exports or owner reports. Today-all-staff summary permission is opt-in by owner and defaults OFF.
3. Owner: all invoices, daily/weekly/monthly/date-range totals, payment-method summary, employee breakdown, void/correction records, CSV export, role assignments and settings.
4. Shop SaaS: one default shop per tenant and lightweight signup/invite; plan/free trial manually controlled in V1. No gateway/payment automation initially. Platform Super Admin manages subscription/tenant metadata, not shop sales by default.
5. Server computes totals and trusts no client amounts; immutable bills after posting; owner void + correcting replacement bill when needed.
6. Fully-paid bills only for FIRST pilot. Cash and manual externally paid modes only; 'due' is Phase 1.1, after UAT. No expense/profit inference.
7. PostgreSQL; one API and one web client, shared DB with tenant scoping/RLS. Browser print (58mm/80mm/A4), no silent hardware access.
8. No inventory or unrelated vertical feature in first release, even if easy to add.
9. GitHub private source backup only. All local build/test/branch/worktree/merge. No GitHub Actions/CI, PRs or GitHub-based deployment.
10. Never delete/mutate previous NexoPOS project; compare working paths before choosing deployment.

## What success looks like
Complete 20 consecutive sample bills at a pilot shop with correct totals and reprint, maintain complete owner-side records, owner and cashier see strictly different information, retry cannot duplicate bill, two shops cannot see each other's data, tested restore possible, no hidden inventory dependency.

## Non-goals & legal
Stock, purchasing, expenses, customer due, profit, staff payroll, barcode, tables/kitchen, pharmacy, cards/payment APIs, offline checkout, fiscal device certification are NOT in V1. A basic receipt is not equivalent to a certified VAT Smart Challan.

## Timeboxing
Implementation targets depend on local environment and team. Gate 1 is a working end-to-end bill, not a dashboard. If first bill cannot be posted end-to-end after an initial timebox, freeze features and compare with the existing POS; no claims of 'faster' until measured.
