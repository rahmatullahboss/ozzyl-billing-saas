# GL-05U — Recorded Refund ↔ Return Document Amount Source Parity

**Date:** 2026-12-06, Asia/Dhaka. **Feature source:** `1a6a0c76cb6026833a6b1a7da3e92786caacd9ec`. **Repository:** `rahmatullahboss/ozzyl-billing-saas`.

## Exactly what changed

Owner-only Return/Partial Return COGS source review now includes a read-only **recorded refund source parity** built only from existing `invoices`, `invoice_payments`, `refund_records`, `invoice_order_partial_returns` and `invoice_order_returns`. The existing GET endpoint, shop-scoped REPEATABLE READ transaction, access controls and source-only GL05Q→GL05T architecture are reused. **No new migration, SQL274, GL write/EXECUTE, role grant, external verification, automatic journal, new approval or new service.**

New `src/retail/gl-return-recorded-refund-source.ts` contributes ten correlated, shop+invoice-scoped SELECT projections: original invoice paid/total, sum of recorded payment events, sum of refund records, sum of full/partial return-document refund amounts, sum of full/partial return credits, standalone legacy-refund amount, unmatched partial/full document counts, and refund record count.

`assessReturnCogsSource` uses exact decimal-string BigInt for these amount/quantity boundaries. It refuses a Return cost candidate on missing/inconsistent source, original paid exceeding total, collected not matching invoice paid, refund records exceeding collections, source-level document refunds+standalone legacy not matching refund records, accumulated return credit exceeding original total, full or partial document refund mismatches, or more than 500 refund records. Mixed partial and standalone legacy refunds fail closed as distinct source classes. **A partial Return with multiple refund rows (internal exchange credit + cash split) can match on exact total amount**, not number of records; external cash payout is not certified.

The Owner UI displays original paid, original recorded collection, recorded refund amounts and document refund amounts, plus `recordedRefundSourceMatched` status. `refundMoneyReconciled=false`, `postedReversalJournal=false`, `inventoryAssetBalanceReconciled=false`, `canPostJournal=false` are **unchanged**; a matched recorded amount does not mean externally paid/settled or independently certified.

## Local acceptance

- Exact source `1a6a0c76...`: **18/18** focused GL05Q→GL05U source tests PASS, including positive split-refund count, wrong amount, wrong collection, document mismatch, overflow/overpayment and mixing legacy/partial negative tests.
- Existing restricted `ozzyl_app` **READ ONLY** PostgreSQL18 `PREPARE/EXPLAIN`: **4/4 PASS**, including new correlated header projections. The test uses synthetic non-merchant UUIDs and does not claim positive merchant financial acceptance.
- Exact-source `Dockerfile.pilot` build of image `ozzyl-billing:gl05u-refund-parity-1a6a0c76-20261206` with matching immutable OCI revision: **PASS** for TypeScript, Vite and esbuild Fastify API.
- No business financial posting, merchant data modification, migration replay, extra role credential, native app rebuild, or independent bank/cash evidence acceptance occurred.

## Remaining

Actual authenticated merchant invoice/return-money evidence acceptance, cash shift payout and external bank/mobile settlement, independent original refund vs reversal source receipt digest, cross-branch/serial/pharmacy exception coverage, immutable source-specific idempotent COGS reversal command and Inventory Asset final reconciliation remain OPEN. Do not enable normal `ozzyl_app` financial posting.
