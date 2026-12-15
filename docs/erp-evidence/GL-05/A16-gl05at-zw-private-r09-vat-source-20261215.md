# GL-05AT-ZW — PostgreSQL 18 Owner-private R09 VAT Return proposal source

**Date:** 2026-12-15. **Roadmap:** GL-05 / TAX-01. **Base verified GitHub Main:** `5137e8f71cacf76158ffd575598a9b5049288331`. **Branch:** `task/gl05at-zw-private-pg18-vat-proposal-20261215`.

**Release status: VERIFIED_LOCAL — Private UNNUMBERED SQL candidate / source-only, NOT a G16 VAT Return writer, NOT a migration and NOT financial posting.**

## Why this is a separate source instead of overriding installed G16 SQL236

The installed `g16_apply_original_partial_return` checks `sum(invoice_lines.total_minor)-invoice.discount_minor=invoice.total_minor` and uses the latter for return-line credit. R09 EXCLUSIVE tax records invoice total as **net + VAT**, so positive-tax originals cannot pass that historical check. Altering historical financial transactions or quietly treating tax as Revenue would be wrong.

GL05AT-ZV PR #179 established a pure TypeScript **hypothetical** net/tax split but did not prove direct PostgreSQL source authenticity. GL05AT-ZW adds a PostgreSQL-side, transaction- and role-bound original-source preview, not an approved statutory tax policy or actual VAT credit.

## New candidate SQL and invariant

`sql/candidates/gl05at_zw_private_r09_vat_proposal_UNNUMBERED.sql` defines `g17_private_r09_vat_return_proposal(shop,invoice,proposed_document_quantities_json)`:

- `SECURITY DEFINER` with controlled search path. Explicit `REVOKE ALL ... FROM PUBLIC,ozzyl_app`. Enforces exact Owner shop GUC, token session and chart owner authorization, and requires a **REPEATABLE READ READ ONLY** transaction. All SQL reads are shop- and invoice-bound.
- Reads **authoritative** `invoices`, `invoice_lines`, `invoice_tax_snapshots`, `invoice_payments` and return/refund-source absence directly, with cardinality, tenant, timestamp, status, uncorrected payment sum, safe numeric caps, original line identity/order and **EXCLUSIVE** tax snapshot total/rate/policy/rounding checks. Does not expose the protected tax snapshot to ordinary `ozzyl_app`.
- Requires a clean original without any existing Return or Refund. Positive original VAT only. Documents are **hypothetical** JSON `{documentId,lines:[{invoiceLineId,quantity}]}`, NEVER signed G16 records, and cannot carry any externally claimed credit/tax/cash fields. Up to **100** original invoice lines, **50** documents, **50** lines/document and **500** total return lines, with duplicate/foreign/over-quantity input rejection.
- Replays the **proposed** allocation: deterministic invoice-line net after discount ordered by `(line_no,id)` with final-line residual; proposed original VAT per line proportional to that net with final-line residual; each returned quantity receives its separate net and VAT credit via cumulative floor before/after. Full return preserves original subtotal and VAT. `additionalRefundRequiredMinor` reports a *possible need*, not an incurred or externally completed refund.
- Returns `status=POLICY_REVIEW_REQUIRED` and **always** `taxAllocationMinor:null`, `taxAllocationApproved:false`, `taxAdjustmentPosted:false`, `receivableJournalPosted:false`, `independentSettlementVerified:false`, `canPostJournal:false`. There is no GL INSERT, stock movement, G16 writer call, cash payout, or app/HTTP route.

## Real PostgreSQL 18 acceptance — not mock calculations

`scripts/gl05at-zw-private-vat-preview-pg18-qa.mjs` creates a disposable **`postgres:18` container with `--network none` and no port publishing**. External database env variables, CI and production are rejected; all data is synthetic and container is cleaned up.

- Discounted original: two lines **401 + 399**, discount **10**, subtotal **790**, rate **1,000 bps**, original VAT **79**, total **869**, original paid **200**. Two proposed full returns yield net **394+396**, tax **39+40**, combined **433+436**. A complete return yields a possible **200** recorded-payment overage requiring *separate, unverified settlement*.
- Final-cent test: subtotal **1,001**, original VAT **100**, three returned units; total credit **366, 367, 368** (net+VAT) preserving original **1,101**.
- Native SQL proposed documents and totals compared **field-for-field** to earlier `previewG16VatReturnAllocation` TypeScript results (not just expected JSON constants). Source query, Owner/tenant/role binding, read-only/repeatable isolation, app-role tax SELECT and function EXECUTE denied, duplicate tax snapshots/line IDs/documents, foreign lines, malformed amounts, over-return, original tax tampering, paid-source drift, prior Return and extra credit field all fail closed. There is **no GL table** in this isolated candidate fixture.

**Executed:** `env -u CI node --import tsx scripts/gl05at-zw-private-vat-preview-pg18-qa.mjs` -> `GL05AT_ZW_PG18_SOURCE_ONLY_PASS`. Prior TypeScript VAT tests **5/5 PASS**; TypeScript `./node_modules/.bin/tsc --noEmit` **PASS**. The independent canonical migration compatibility smoke on the current base: **335/335 apply + 335/335 replay PASS** in isolated PostgreSQL 18, original GL05AL/AI RLS, ACL and immutable receipts PASS. This **does not** mean actual SQL236 VAT-return execution or statutory proof has been accepted.

## Work remaining for complete GL-05

1. Adopt a versioned, jurisdiction-appropriate VAT Return/correction-document policy with a signed allocation rule and tax/revenue allocation source tied to the original invoice snapshot.
2. Build a distinct G16 VAT-compatible **actual Return & stock custody writer** without altering historical SQL236, and include signed line/document net-VAT source identity under all stock/serial/pharmacy/refund rules.
3. Private owner-recognized, immutable **Revenue debit / VAT liability debit / AR credit** plus compensating physical COGS journal pair; no unbalanced, double-booked, stale/fiscal-closed or tenant-skipping posting.
4. Independently post/refine Cash/Bank/Mobile recorded refunds and payout settlement reconciliation. Do not infer a payment from `refund_records`; historical merchant, chart, bank/cash and statutory UAT remain open.
5. No Production SQL or role grant in this branch. Live Restaurant and GL migration/runtime are unaffected.
