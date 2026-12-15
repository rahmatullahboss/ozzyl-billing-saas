# GL-05AT — Canonical Partial Return Credit Replay (read-only)

**Date:** 2026-12-15. **Base source:** Main `555233d25c76448fe63f1ffbdbd02e294f2dfb5a`.
**Scope:** Continue GL05AN (LIVE read-only due review) and GL05AS (Main-merged, uninstalled private original-tax evidence). No duplicated order/return/stock writer and no GL/AR/refund writer.

## Important existing policy

The current G16 partial-return writers (including `sql/236_agent6_forward_agent6_g16_manual_partial_refund_select_successor.sql`, lines 122–154) validate **`sum(invoice_lines.total_minor) - invoice.discount_minor = invoice.total_minor`** and calculate:
- Per original line, sort by `line_no,id`, allocate total invoice value with `floor(lineGross * invoiceTotal / gross)` for all but the last line; last line receives exact residual.
- Per return line, credit delta is `floor(lineNet * (priorQuantity + returnedQuantity)/originalQuantity) - floor(lineNet * priorQuantity/originalQuantity)`.

**Consequently tax-bearing partial returns are not yet safely represented by this canonical money policy**; the model must not silently allocate revenue/VAT or post an AR/tax journal. Even a verified **original** tax snapshot alone cannot prove its partial return VAT split.

## Implemented source-only boundary

- `src/retail/gl-partial-return-credit-replay.ts`: deterministic, bounded (up to 100 invoice lines, 50 partial-return documents, 500 partial lines) proof replay. Checks GL05AS matched private Owner original-tax identity **shop + invoice**, GL05AI original booked pair / money source, GL05AN recorded due, exact original line gross/discount, ordered allocation and cumulative rounding, every line identity, no duplicate document/line, quantity ceilings, recorded refunds, document line sums, all monetary ceilings and remaining invoice/payment/due equality. Malformed or inconsistent payload is **BLOCKED**, no exceptions or inferred money.
- For an explicitly tax-free original with fully matched ordinary return credit: `ZERO_TAX_CREDIT_MATCHED_UNPOSTED` returns an **unposted provisional revenue reduction** equal to documented credit, with tax allocation null, refund settlement false, receivable GL false and `canPostJournal:false`. It is neither a journal instruction nor a tax compliance certification.
- For a tax-bearing original: `TAXED_RETURN_SPLIT_NOT_SUPPORTED` returns **no** provisional revenue split and no tax allocation/posting permission. The existing G16 receipt cannot certify taxed return credits.
- `src/retail/gl-partial-return-credit-source-sql.ts`: three shop+invoice-bound, bounded `SELECT` queries for original line, partial document and linked return line source. The query strings have **no app API route or direct tax-snapshot SELECT**. Future wiring must use the same authenticated Owner repeatable-read database snapshot as GL05AI, GL05AN and independent GL05AS source verification. Without that transaction and authorized privileged reader, this remains source-only.
- Small hardening of GL05AS proof result: its matched response now carries shop/invoice identities, and blocked results carry null identities. This prevents an otherwise valid original tax proof from being silently reused for a different tenant/invoice.

## Verified QA

- `node --import tsx --test tests/gl05at-partial-return-credit-replay.test.ts tests/gl05as-private-original-tax-proof.test.ts tests/gl05an-partial-tax-receivable.test.ts`: exact rounding, multi-return cumulative credit, recorded-not-settled refunds, forged tenant/identity/amount/timestamp, payload injection, missing entries and source mode tampering, tax-bearing block, no journal. All targeted tests PASS.
- `env -u CI node --import tsx scripts/gl05at-credit-source-pg18-qa.mjs`: ephemeral, `--network none`, no port-mapped isolated PostgreSQL 18; all three SELECT sources return their exact six in-tenant rows, omit cross-tenant and orphan return rows, and enforce invoice filters. No Production connection/credentials.
- TypeScript/build and exact Main integration must be verified before merging. No migration, grant, financial production write or deployed runtime change is part of this slice.

## Remaining before any financial posting

1. Bind original/return source to the **same Owner-authorized transaction** and independently replay original tax proof; later accept/deny candidate based on actual canonical source and historical policy.
2. Design and QA tax-bearing partial-return canonical credit distribution, discounts and statutory tax reversal **without changing existing sold/returned invoices retroactively**.
3. Admission and idempotent journals for Revenue/AR/Tax plus the already prepared GL05AM physical COGS candidate: exact original receipt + immutable source + period + chart mapping + existing posting/audit reconciliation; no generic app writer permission.
4. Independent bank/mobile/cash/exchange refund settlement and reporting parity (recorded method or cash-shift label is not settlement proof). REST-09 open PR #156 reserves SQL343–348: no competing numbered migration.

**Release gate:** This is a **SOURCE-ONLY** acceptance slice, not an authorization to install or deploy a new journal or tax writer. GL05AN stays unchanged on Production.
