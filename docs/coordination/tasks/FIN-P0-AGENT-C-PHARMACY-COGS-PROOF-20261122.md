# Agent C — pharmacy acquisition versus canonical COGS and refund report parity

Date 2026-11-22. Implementation 8d33ffd6aa9c93061361632a50ac7be15737ca8b. Branch task/final-agent-c-g10-finance-20261122, previous 91b29661. A00 integrated baseline remains c86dbab9 / 87 candidates; Agent E branch observed e1b05644, containing newer custody proposals not yet reconciled with A00 whole-lot receipts.

## Delivered
- Original sale movement, original pharmacy batch SALE allocations, immutable GRN receipt and manufacturer provenance, exact rational acquisition comparison (round only once), independent canonical posted shop moving WAC. No second cost writer or stock/cash posting. Missing/ambiguous/truncated evidence yields null; bounded scan; owner-only existing physical evidence API and COGS panel.
- Product audit UI accepts already implemented supplier return, disposal, mixed/full refund cost statuses. Disposal period report now resolves original receipt/opening source identities and exact versions, not merely their presence.
- Invoice COGS detail includes actual certified immediate REFUND recovery; intact/mixed/damaged recovery and cost match existing verified branch margin. Uncertified immediate refund or mismatched recovery snapshot stays unknown. Existing tracked return evidence preserved.

## Verified
Fresh disposable PostgreSQL 18 port 55971: 87/87 combined candidates, 87 original migration receipts unchanged. Initial port 55897 already occupied; no other agent container was stopped. Native pharmacy location/FEFO/manufacturer/transfer/quarantine 13/13 with varied source costs: 14 pieces 1900 minor original pool; local sale 4 pieces, lot acquisition 500 minor, posted WAC 543 minor, comparison -43; cashier denied. Native finance period 15 PASS groups, pack/refund 6/6 including invoice COGS detail, integrated operating result, supplier 6/6, refund/allocation/payout 10/10. Focused 84/84, typecheck and diff check PASS. Own disposable container stopped. Added opt-in to existing A00 pharmacy test runner; default fixture remains unchanged. No real-device/browser execution claimed.

## Unresolved
Actual independent payment correction/reversal (currently review-only), ACTIVE G10 exchange and warranty settlement, future pharmacy disposition/return cost integration require A00 reconciliation with Agent E exact custody proposals and original trigger order. Lot acquisition comparison is not posted exact lot COGS. Audited net profit/branch expense policy not certified. Existing financial and physical writers and release holds remain in place. No new migration, admission, production deployment or real financial data changes.
