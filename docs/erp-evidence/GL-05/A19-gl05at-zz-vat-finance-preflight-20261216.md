# GL-05AT-ZZ — VAT Return financial pair preflight (source-only)

**Date:** 2026-12-16. **Roadmap:** GL-05 / TAX-01. **Owner/integration:** A00 Finance. **Base:** GitHub Main `d861f5b63449e43715993c13e90c1e17d2972b24`. **Branch:** `task/gl05at-zz-vat-finance-pair-preflight-20261216`.

**Status: IMPLEMENTED ON TASK BRANCH / ISOLATED RUNTIME TEST 7/7 PASS / TYPECHECK NOT RUN / NOT MERGED / NOT PRODUCTION.**

## Scope / files

- `src/retail/gl-vat-partial-finance-pair-preview.ts` — builds exactly two separate source-bound, balanced, integer-minor **proposals** for the confirmed G16 VAT allocation: **Dr Sales Revenue (net), Dr VAT Liability, Cr Accounts Receivable (net + VAT)**; **Dr Inventory Asset, Cr COGS** for fully restocked original booked cost.
- `tests/gl05at-zz-vat-finance-pair-preview.test.ts` — seven targeted test cases: balancing and posting denial, deterministic digest vs evidence mutation, second return ceiling, forged VAT/tenant/duplicate/refund/paid original denials, invalid chart/stock/prior receipt/date, original value and original booked COGS caps.
- This note. **No changes** to numbered SQL, production roles, schema manifest, original G16 SQL236/SQL247/SQL248, zero-tax ZR, or VAT source ZX.

## Hard safety boundaries

Source-bound here means the proposal incorporates *supplied* identifiers, immutable receipt digests, signed allocation lines, stock return digests, prior totals and chart account revisions. It does **not** independently read/verify PostgreSQL source rows. Forged but shape-valid digests could pass this in-memory proposal; the result is *never authorization*.

It strictly restricts this preflight to originally **unpaid**, VAT-positive **EXCLUSIVE** invoice amounts with **zero recorded refunds**, 1–50 matching allocation lines, original net/VAT and COGS ceilings, same-shop accounts and correct GL account kinds. Prior journal receipt chains are input hints; they are **not** proven by this function. Candidate accounts must be active with valid revisions. Returns `canPostJournal=false`, `statutoryVatPolicyApproved=false`, `independentRefundSettlementVerified=false`, `sourceRevalidatedInPostgres=false` unconditionally. Even a REVIEW_ONLY outcome includes missing policy/source/period/poster blockers; the output must not be sent to any existing journal writer.

## QA and next gates

**TARGETED RUNTIME QA: 7/7 PASS** on authorized $pos server (Node v22.23.2), source copied directly from this GitHub task branch to an isolated folder outside the shared checkout. Test used `node --experimental-strip-types --test gl05at-zz-isolated-qa-20261216/tests/gl05at-zz-vat-finance-pair-preview.test.ts`. Only the two runtime `.js` import specifiers in this isolated copy were changed to `.ts` for native Node resolution; GitHub source logic is unmodified. Includes the signed multi-line net 394+396, VAT 39+40 and total 433+436 order-independence test. **TypeScript `tsc --noEmit` NOT RUN** because TypeScript compiler / `tsx` loader are absent from that isolated checkout. **PostgreSQL18 SQL E2E NOT RUN**; no private posting function was created or executed. POS connector opened the authorized repository at `/data/pos/ozzyl-billing-saas`, but it was on the shared A00 orchestration branch, **1,011 commits behind origin/main**; we did not modify or switch that shared worktree. Before merge, reproduce tests with the exact GitHub import-specifier layout in an isolated complete checkout on verified PKR/pcare, run `node --import tsx --test tests/gl05at-zz-vat-finance-pair-preview.test.ts` and `./node_modules/.bin/tsc --noEmit`, then self-review and integrate only after those targeted gates.

**NEXT:** Develop PRIVATE UNNUMBERED PostgreSQL18 same-XID journal candidate that independently locks original Invoice+COGS posted receipts, R09 snapshot, current ZX signed allocation, actual G16 physical stock movements, all historical prior return/GL audit rows, fiscal policy and open accounting period. Verify source digest and signed line allocation at database authority (never trust client preview); ensure exact replay, tenant and wrong Owner denial, concurrent idempotency, paired journal atomic rollback after injected second journal fault. Tax correction/credit-note policy must be versioned and adopted before any real tax liability mutation; paid/refund cases demand independently verified settlement. All real posting, role EXECUTE, migrations, Production activation and refunds stay OFF.
