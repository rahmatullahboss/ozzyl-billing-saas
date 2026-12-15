# GL-05AT-ZR — Narrow original-booked zero-tax Partial Return financial journal pair

**Date:** 2026-12-15. Development base: `9091c39bf05a7500dae0abee7844d6aa77454d9c`. This is a **PRIVATE, UNNUMBERED SQL candidate only**, not a Production SQL migration, runtime API, posting grant, cash disbursement or merchant activation.

## Defensible first financial scope (deliberately very narrow)

The legacy GL05AM private physical COGS writer is already source-locked and tested. A newly proposed companion `g17_post_tracked_partial_zero_tax_pair(shop,invoice,partial_document)` extends it to **one original fully delivered/restockable tracked simple PCS line**, **zero original sales tax and discount**, **unpaid original invoice and no payment records**, and **no recorded cash/bank/mobile refund, exchange, full/mixed returns or cross-tenant source**. Original Invoice and COGS journal receipts must have been posted and independently verified *before* the partial return. Documents must have exact original SALE, G16 return custody and positive physical restock evidence.

For every partial document, replay exact cumulative G16 zero-discount/zero-tax line credit rather than infer a percent from a refund. Revalidate original locked digest, physical return, current chart accounts and OPEN accounting period. The private SQL function invokes the existing GL05AM **COGS restoration journal** in the same PostgreSQL transaction and posts a second immutable audited **Sales Revenue DEBIT / Accounts Receivable CREDIT** entry for the exact document credit. A failure creating/validating either entry rolls back both. Repeated call returns exact immutable journal receipt; two chronological partial documents never duplicate an earlier receipt. Journal source identity `<invoice-uuid>:<document-uuid>` is chosen to identify orphan prior financial events for this invoice, even if the original return document has since disappeared.

**No VAT allocation**, because tax-bearing originals are intentionally excluded. **No refund journal or independent bank/cash settlement**, because recorded refunds and any original payment are excluded. No claim that a source-only synthetic journal equals a real merchant payment. No API endpoint or app role EXECUTE grant. No generic GL INSERT grant. Historical GL257 immutability, GL260 accounting period gate, chart-account and tenant scope remain required.

## Exact files

- `sql/candidates/gl05at_zr_zero_tax_partial_revenue_pair_UNNUMBERED.sql`: private Owner-authorized `SECURITY DEFINER` source-locked journal pair; `REVOKE ALL ... FROM PUBLIC,ozzyl_app`. **Not in migration manifest**, never installed in Production.
- `tests/gl05l-cogs-post-pg.integration.test.ts`: optional `GL05AT_ZR_LOCAL_QA=YES` synthetic zero-paid branch. The existing GL05L baseline still runs unchanged without the flag. Real PostgreSQL 18 verifies 400+400 document credits, 40+40 physical costs, immutable journal/audit pairs, exact idempotent replay, closed period, stale accounts, unpaid-to-paid transition, altered original tax/discount, phantom refund, source identity/orphan prior journal and cross-tenant denial. All journal changes in the new branch are rolled back and confirmed absent.
- `scripts/gl05at-zr-private-zero-tax-pg18-qa.mjs`: random disposable local `postgres:18` Docker with **loopback-only** `127.0.0.1:55492` binding; refuses CI, production and external database target environment variables. Starts synthetic database, tests original GL05L baseline and ZR branch separately, checks PASS, removes container. No Production credentials or Production SQL.

## Verified tests

- `env -u CI node scripts/gl05at-zr-private-zero-tax-pg18-qa.mjs`: **`GL05AT_ZR_DISPOSABLE_PG18_PASS`** (old GL05L + ZR mode 1/1 each). Real SQL journal pair and audit receipt, exact replay, reversible synthetic journal writes, negative tax/discount/payment/period/cross-shop cases, normal app EXECUTE denied.
- `env -u CI GL05AL_LOCAL_QA=YES node --import tsx scripts/gl05ai-partial-money-pg18-qa.mjs`: after rebase on Main `19c7e438` (REST09D SQL349), **335/335 canonical migration apply, 335/335 replay**, and GL05AL/AM private functions schema/ACL PASS. No production migration from this branch.
- Existing GL05Q, GL05AN/AS/AT/TX/RS read-only regression: **74/74 PASS**.
- `./node_modules/.bin/tsc --noEmit`: **PASS**, `npm run build` Web/API: **PASS**, `git diff --check`: **PASS**.
- Production read-only GL05X census on this date: 16 invoice rows, 1 original SALE movement, **0** return movements, **0** original booked COGS, **0** GL journals/audits, **0** Partial Return docs/refunds/payouts. Generic app journal INSERT/COGS EXECUTE both false; no real merchant source exists for actual partial journal acceptance.

## Remaining admission gates, not silently implied by this PR

1. Tax-bearing G16 partial-credit Revenue/VAT split needs separately certified line-level VAT policy and original tax snapshot allocation, with rounding and reversal limits.
2. Originally paid, partly refunded, mixed, multi-line, serial, pharmacy batch, damaged or non-restockable returns are **not covered** by this zero-tax/unpaid-only candidate. Independent cash handover and bank/mobile provider statement proof is still absent.
3. GL05AL/AM and this ZR are **source candidates**. Numbering/installer/permission governance, registered migration compatibility against latest Main, a safe dedicated owner privileged writer transport, source/GL fiscal journal reconciliation, concurrent period tests and real merchant UAT remain separate approvals.
4. Do not deploy SQL to Production, grant app EXECUTE or invoke it on live merchant data. Live REST09 production image must remain untouched.

**Status:** Source-only tested candidate, not a production financial posting release.
