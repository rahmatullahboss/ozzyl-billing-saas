# GL-05AT-ZV — Original R09 exclusive-VAT Partial Return preview, NOT a tax writer

**Date:** 2026-12-15. **Roadmap:** GL-05 / A00 Finance + TAX-01 dependency. **Base GitHub Main:** `14502d7915ba631dab064381668cfa0dae36f3f7`. **Branch:** `task/gl05at-zv-vat-allocation-preview-20261215`. **State: MERGED / VERIFIED_LOCAL ([PR #179](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/179), Main `95d28765c45152d3a508d160d925fe282c611c10`) / SOURCE-ONLY PROVISIONAL DESIGN; NOT installed or approved**.

## Actual blocker

The latest installed G16 procedure in `sql/236_agent6_forward_agent6_g16_manual_partial_refund_select_successor.sql` uses `SUM(invoice_lines.total_minor) - invoices.discount_minor = invoices.total_minor`, and calculates each return credit by splitting that gross invoice total. An original **R09 `EXCLUSIVE` VAT snapshot** instead records `invoice_total = original_line_gross - original_discount + original_tax`. Thus a VAT-bearing original cannot pass the existing G16 return writer's ordinary financial parity. Using a source-only private tax readback to invent a revenue/VAT credit or grant automatic GL posting would be unsafe. No statutory VAT/Mushak rule or provider refund settlement is certified by this exercise.

## New bounded, fail-closed hypothetical calculation

The new pure TypeScript module `src/retail/gl-partial-vat-allocation-preview.ts` requires a separately validated Owner-private GL05AS original tax proof with EXACT R09 `EXCLUSIVE` subtotal, policy version, 0–10,000 bps rate, rounded original tax, original gross/discount/total and tenant. Inputs are **proposed future** Partial Return documents; they are NOT signed posted G16 documents and are not accepted as proof of money movement. It validates up to 100 original invoice lines, 50 proposed documents, 50 distinct lines/document and 500 proposed return lines, no repeated document/line, no over-return, no stale/foreign source, no numeric overflow. It then explores this **unapproved** candidate allocation model:

1. Original discounted revenue per line: `floor(line_gross*original_subtotal/original_gross)` for non-last lines ordered by `(line_no,id)`; the last line receives the exact residual.
2. Original tax per line: `floor(line_discounted_net*original_tax/original_subtotal)` for non-last lines; the last receives the exact residual.
3. For each subsequent proposed returned quantity, net credit and tax credit are calculated *separately* as the difference between cumulative floored allocations before/after that quantity. No second allocation of previously credited tax.
4. The proposed document total is `netCredit + taxCredit`. An estimated cash/bank/mobile refund **need** is `max(0,original_paid - (original_total - cumulative_combined_return_credit))`, not a recorded or actually settled refund.

This model preserves the invoice-level net/tax totals across a full return, but is **NOT yet** an adopted VAT-credit policy, does not address statutory VAT documents, taxable discounts, statutory correction dates or future mixed tax rates. It is a deterministic design hypothesis only.

The return value ALWAYS carries `taxAllocationMinor:null`, `taxAllocationApproved:false`, `taxAdjustmentPosted:false`, `receivableJournalPosted:false`, `independentSettlementVerified:false` and `canPostJournal:false`. Positive original tax returns `POLICY_REVIEW_REQUIRED` plus exact amounts explicitly named **proposed**, with blockers `CURRENT_G16_POSITIVE_VAT_RETURN_WRITER_NOT_COMPATIBLE` and `RETURN_VAT_ALLOCATOR_NOT_ADOPTED_OR_STATUTORILY_VERIFIED`. Malformed proof/data returns `BLOCKED` with **all figures null**, zero tax `TAX_NOT_APPLICABLE`.

## Tests actually executed

`node --import tsx --test tests/gl05at-zv-vat-allocation-preview.test.ts`: **5/5 PASS**. Cases include original gross 401+399, discount 10, original subtotal 790, R09 10% VAT 79: two full line returns propose net **394+396**, VAT **39+40**, combined **433+436**, with a **200** recorded payment requiring an eventual 200 refund after the complete return (not settled). Separate no-discount 401+399, net800, VAT80 proposes **439+441**. Third case with one line net1,001, VAT100, qty3 tests last-cent cumulative split **(333+33), (334+33), (334+34)**, total1,101. Tampered proof/rate/tenant/gross, duplicate or unknown lines, over-quantity and zero tax are also tested.

`./node_modules/.bin/tsc --noEmit`: PASS. No SQL migration, DB schema, G16 procedure, runtime route, frontend UI, grant or Production financial data changes. Existing GL05AT-ZP private payment/Return PG18 evidence is separate, reused only for unchanged code.

## Next admission work (still open)

- Define an explicit, versioned Owner/finance-approved VAT credit allocation, fiscal invoice/correction contract and R09 tax-snapshot source (with role/RLS proof).
- Build a new guarded **G16 VAT-compatible** Partial Return source writer with exact signed document-level net/VAT credit fields and carryforward constraints; do not mutate historical G16 source receipts.
- Build separately source-locked Revenue/Tax/AR and COGS compensating GL writer with exact tax journal checks, audit/idempotency, multi-return residual/rounding, closed-period/correction and tenant tests.
- Real Shop/merchant UAT and independent cash/bank/mobile settlement/treasury evidence before any external-transfer claim. Paid/refunded/serial/pharmacy/damaged return variants remain distinct.

## Independent post-merge Production audit

Production image remains `ozzyl-billing:rest09f-2fddbc-20261215` revision `2fddbcab728ac48705555223c2e921aea6a9e79b`, **healthy**; PostgreSQL container **healthy**. `node scripts/gl05x-readonly-live-source-inventory.mjs` PASS: 16 invoices, 1 SALE movement, **0** Return movements, **0** booked COGS, GL journals or GL audits, **0** refunds or payouts, app journal INSERT/COGS EXECUTE both false. Paired encrypted R2 DB/media restore marker `FRESH_DB_MEDIA_RESTORE_MARKER` PASS. Storage HEALTHY: 92.26 GiB / 6.51% free. Neither PR installed private SQL or deployed finance posting. The VAT model is not an adopted statutory tax allocation and real merchant source/settlement proof is missing.
