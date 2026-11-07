# Ozzyl Billing — F5 Finance Integrity Restored-Copy Gate (Partial)

**Date:** 2026-11-07 (Asia/Dhaka)
**Worktree:** `fix/billing-finance-reconcile-gate-20261107` (rebased on F4 `f174891`; final commit recorded in Git)
**Purpose:** Catch NEW money, reservation or handover inconsistencies before a release. This is not a new ERP or a live data repair task.

## Exactly what changed

The existing release-only `scripts/verify-production-copy-preflight.mjs` now imports `scripts/verify-finance-integrity.mjs` and runs **seven read-only count assertions inside a single PostgreSQL REPEATABLE READ READ ONLY transaction**. This happens after restored-copy migration/fingerprint comparison and before disposable synthetic tenant creation. Each mismatch fails the release gate by **invariant name only**, without customer, shop or invoice details in logs.

| Check | Expected invariant |
|---|---|
| invoicePaymentMatch | Every invoice `paid_minor` equals the immutable `invoice_payments` sum. |
| invoicePaymentBounds | All invoices satisfy 0 <= paid <= total. DB currently also enforces `invoice_order_paid_bounds` against direct updates. |
| expensePaymentMatch | Every expense's cached paid amount equals recorded expense-payment events. |
| physicalStockBounds | On-hand >= reserved >= 0 for every catalog product. |
| deliveryLineBounds | Every invoice line has 0 <= delivered <= sold quantity and nonnegative reservation. |
| productReservations | Catalog product's current reserved balance equals active tracked invoice-line reservations, by shop/product. |
| deliveredHandoverAgreement | Tracked delivery line's cumulative delivered quantity equals immutable handover-line sums by same shop/invoice/line. |

These are **current-state coherence** checks. They do **not** rewrite historical entries or insert adjustments, create a second ledger, use a worker, modify tax settings, or change the checkout UI. The helper is not an API route and is not authorized for ad-hoc direct production use.

## Evidence

- Read-only live-owner query for four baseline counts before change: **0 invoice/payment mismatches, 0 overpaid invoices, 0 expense/payment mismatches, 0 stock bounds mismatches**.
- Disposable PostgreSQL QA: **108 PASS, 0 FAIL, 4 default gated SKIP** on the F4-integrated candidate; prior standalone F5 candidate 105 PASS / 4 SKIP. Native test creates a full-paid invoice, a tracked credit reservation and partial handover in a disposable shop; tests detect deliberately inconsistent payment cache, phantom reservation, and handover quantity mismatch. The DB constraint rejects a deliberate overpay update with PostgreSQL `23514`. The valid partial-handover quantities reconcile once restored.
- `npm run build`: PASS. `npm run test:ops`: **18/18 PASS**.
- Actual earlier encrypted production archive `ozzyl-billing-2026-11-07T00-35-42.723Z-7c0e861f.pgc.gcm` restored in isolated localhost PostgreSQL only. Migration double-run, 17 historical baseline fingerprints, 20 forced-RLS tables, two-tenant role and 7/7 finance checks PASS; **10 original invoices unchanged**. No query or mutation targeted the live database by the new preflight.
- Independent exact-diff static review: **NO P0/P1**. The reviewer did not independently rerun tests.

## Remaining and limits

- **F5 remains PARTIAL:** line/subtotal/discount/tax vs invoice total, legacy full-paid rules, refund-record agreement, stock-movement ledger and alternate-writer writes need separate validated controls. Current seven checks cannot establish full correctness of actual product return custody or external refund settlement.
- Native synthetic partial-handover fixture intentionally checks **quantity evidence**, not actual physical stock SALE movement; the stock engine has separate acceptance tests. Do not count it as complete physical UAT.
- Only the production-copy preflight calls this helper. It assumes a caller-provided privileged connection to an **isolated restored database**, not a live production SQL endpoint; use original script's strict local container guard.
- Queries are bounded by the outer preflight process/isolated container constraints, but no per-query statement timeout is introduced here. Profile scale with representative data before substantially growing shop count.
- New code is release **verification only**. No new migration, no app code/UI change, no Docker recreate or production deployment is necessary. F3 concurrent API report-level certification, G01 tracked paid refunds and human/device UAT remain the separate P0 work tracked in `docs/production-readiness-20261107/MASTER-LEAN-GOLIVE-BN.md`.
