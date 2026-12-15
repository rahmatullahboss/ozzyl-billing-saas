# GL-05AT-ZM — Multi-line zero-tax Partial Return journal contract

**Date:** 2026-12-15. **Roadmap ID:** GL-05, A00 Finance. **Development source base:** GitHub Main `078b0584dbd425d5695f9e5cf20833bd7832173d`; branch `task/gl05at-zm-multiline-zero-tax-private-20261215`. **State: VERIFIED_LOCAL / PRIVATE SQL CANDIDATE — NOT PRODUCTION POSTING.**

## Why VAT is not currently admitted

The installed G16 Partial Return procedure defined by `sql/236_agent6_forward_agent6_g16_manual_partial_refund_select_successor.sql` explicitly requires `SUM(invoice_lines.total_minor)-invoices.discount_minor = invoices.total_minor` (the writer rejects otherwise). A VAT-exclusive invoice whose total includes VAT cannot safely use that exact G16 partial credit calculation. It is **not** a reason to impute tax/Revenue from a recorded refund. A versioned G16 tax-compatible writer, applicable VAT correction and separate statutory review are dependencies for tax-bearing merchant posting. The existing private GL05AS/AT-TX snapshots do not allocate VAT or turn into production finance authorization.

## Changed source / functional contract

`sql/candidates/gl05at_zr_zero_tax_partial_revenue_pair_UNNUMBERED.sql` now supports **1–100** tracked original simple PCS lines, **1–50** Partial Return documents, **1–50 distinct return lines per document**, and no more than **500** total return lines; all original lines must have been fully delivered and have verifiable physical COGS. It remains zero-tax, zero-discount, originally unpaid, zero recorded refund, and fully restocked only. Original total must equal the sum of original line totals, and all return records and line IDs must be covered exactly.

Each document's credit is replayed using the historical G16 *line-by-line cumulative floor*, not rounded as one document total:

`floor(line_gross_minor * (prior_return_qty+doc_return_qty) / original_qty) - floor(line_gross_minor * prior_return_qty / original_qty)`

Since original tax and discount are **zero**, the original line amount is exactly the G16 net allocation. Sum verified line credits to the document header. Any duplicate document line, missing invoice line, orphan line, incomplete restock, count overflow, changed source credit, money/refund/tax/custody mismatch, cross-tenant request, old undocumented journal or closed fiscal period **fails closed**. Both the physical Inventory Asset debit/COGS credit and Sales Revenue debit/AR credit are written inside one *private* PostgreSQL transaction, with two separate immutable audited journal receipts per return; exact retry returns original IDs. The new source does not authorize cash/bank/provider refund settlement, app-role journal INSERT, HTTP finance posting, serial/pharmacy/damaged returns, multi-currency or VAT.

## New independent PG18 regression

`tests/gl05at-zm-multiline-pg18-fixture.ts` sets up one synthetic tracked invoice with two simple PCS invoice lines **401+399**, each 2 units, and two chronological Partial Return documents:

| Document | Line #1 cumulative credit | Line #2 cumulative credit | Total credit | Restored COGS |
| --- | ---: | ---: | ---: | ---: |
| First | 200 | 199 | 399 | 40 |
| Second | 201 | 200 | 401 | 40 |
| **Total** | **401** | **399** | **800** | **80** |

Before either Return the original Invoice+COGS immutable journal pair is actually posted and audited in a **disposable local PostgreSQL18 database**. Two physical SALE movement/source events and four Return movement/cost/location witnesses use chronological distinct custody and independently verified original evidence. Both private COGS and Revenue/AR journals are posted for each document, exact retries checked, and four return-specific immutable audit entries verified.

Additional negative cases: altered earlier line credit blocks later journal; taxed original snapshot blocks; wrong tenant blocks. An injected **Revenue-insert rejection trigger**, installed only under an isolated test savepoint, executes after the COGS journal was tentatively inserted; the failed pair is rolled back, confirming no stranded COGS-only posting. The entire synthetic invoice and all journal/stock/return rows are then rolled back, with absence asserted. No Production data or privileges are changed.

`tests/gl05l-cogs-post-pg.integration.test.ts` invokes the ZM fixture only with `GL05AT_ZM_LOCAL_QA=YES` in an already isolated, authenticated PG18 test. The guarded `scripts/gl05at-zr-private-zero-tax-pg18-qa.mjs` now requires that new marker and also tests its unchanged original GL05L baseline. It refuses production, CI, external DB variables, and a preoccupied localhost port; all Docker QA data is disposable.

## Verification / release boundary

- **PG18 source-locked GL05AL/AM/ZR/ZM**: `env -u CI node scripts/gl05at-zr-private-zero-tax-pg18-qa.mjs` => **PASS** (baseline and ZM branch, 1/1 each, explicit `GL05AT_ZM_MULTILINE_ATOMIC_SPLIT_399_401_PASS`).
- TypeScript: `./node_modules/.bin/tsc --noEmit` => **PASS**.
- No migration file numbered or added to `MIGRATION_FILES`, and no API, UX, app role EXECUTE or GL INSERT grant. Runtime Web/API production image is deliberately unchanged.
- Earlier GL05AT-ZR narrow private writer, 335/335 canonical migration apply/replay (at REST09D baseline), and 74/74 Return/Tax/refund read-only regressions remain historical evidence; a Main source advancement changes which manifests need revalidation before any future release.

**Remaining:** G16 VAT-exclusive Partial Return tax integration, justified Revenue/VAT split and rounding, original paid/recorded refund cases with independently posted payment/settlement and bank/cash proof, damaged/serial/pharmacy return cost and source custody, production source registration, role-bound release tool and real merchant acceptance. **Do not activate finance posting or apply this SQL in Production merely because these synthetic tests pass.**
