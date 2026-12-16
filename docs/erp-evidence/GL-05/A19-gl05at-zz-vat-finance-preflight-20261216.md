# GL-05AT-ZZ — VAT Return financial pair preflight (source-only)

**Date:** 2026-12-16. **Merge:** [PR #189](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/189), Main `6ddb80a2ecb485e9fe0bee376b10f772806bf378`. Original conflicted draft [#186](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/186) closed unmerged. **Roadmap:** GL-05 / TAX-01. **Owner/integration:** A00 Finance. **Reconciled base:** GitHub Main `b37dd4c784e26036a28617463ae94d335d9e9ce2`. **Branch:** `task/gl05at-zz-verified-main-reconcile-20261216`.

**Status: IMPLEMENTED ON RECONCILED BRANCH / ISOLATED EXACT-IMPORT RUNTIME TEST 7/7 PASS / STRICT TARGETED TYPESCRIPT PASS / MERGED MAIN / NOT PRODUCTION.**

## Scope / files

- `src/retail/gl-vat-partial-finance-pair-preview.ts` — builds exactly two separate source-bound, balanced, integer-minor **proposals** for the confirmed G16 VAT allocation: **Dr Sales Revenue (net), Dr VAT Liability, Cr Accounts Receivable (net + VAT)**; **Dr Inventory Asset, Cr COGS** for fully restocked original booked cost.
- `tests/gl05at-zz-vat-finance-pair-preview.test.ts` — seven targeted test cases: balancing and posting denial, deterministic digest vs evidence mutation, second return ceiling, forged VAT/tenant/duplicate/refund/paid original denials, invalid chart/stock/prior receipt/date, original value and original booked COGS caps.
- This note. **No changes** to numbered SQL, production roles, schema manifest, original G16 SQL236/SQL247/SQL248, zero-tax ZR, or VAT source ZX.

## Hard safety boundaries

Source-bound here means the proposal incorporates *supplied* identifiers, immutable receipt digests, signed allocation lines, stock return digests, prior totals and chart account revisions. It does **not** independently read/verify PostgreSQL source rows. Forged but shape-valid digests could pass this in-memory proposal; the result is *never authorization*.

It strictly restricts this preflight to originally **unpaid**, VAT-positive **EXCLUSIVE** invoice amounts with **zero recorded refunds**, 1–50 matching allocation lines, original net/VAT and COGS ceilings, same-shop accounts and correct GL account kinds. Prior journal receipt chains are input hints; they are **not** proven by this function. Candidate accounts must be active with valid revisions. Returns `canPostJournal=false`, `statutoryVatPolicyApproved=false`, `independentRefundSettlementVerified=false`, `sourceRevalidatedInPostgres=false` unconditionally. Even a REVIEW_ONLY outcome includes missing policy/source/period/poster blockers; the output must not be sent to any existing journal writer.

## QA and next gates

**TARGETED RUNTIME QA: 7/7 PASS** on verified `pcare` hostname reached exclusively with `$pos`, Node 22.23.2. Source and test from GitHub branch were copied byte-for-byte to an **isolated** `/data/pos/gl05at-zz-isolated-qa-20261216` workspace with unchanged `.js` relative imports. Unmodified journal proposal and opening account dependencies were also copied, and their blob SHA matched latest Main. `node --import tsx --test tests/gl05at-zz-vat-finance-pair-preview.test.ts` exit 0, **7/7 PASS**, including signed multi-line net 394+396, VAT 39+40, combined 433+436 and negative cases.

**STRICT TARGETED TYPECHECK: PASS:** `./node_modules/.bin/tsc --noEmit --strict --target es2022 --module nodenext --moduleResolution nodenext --types node src/retail/gl-vat-partial-finance-pair-preview.ts tests/gl05at-zz-vat-finance-pair-preview.test.ts` exit 0. Isolated QA folder contains locally installed TypeScript, tsx and @types/node; shared POS checkout and Production were not modified. **Full project build/tsc NOT RUN**; PostgreSQL18 journal posting/integration NOT RUN. This PR adds no SQL migration or DB writer. The earlier source branch had conflicted with latest REST-09I/J tracker updates; this replacement branch starts at current Main without changing Restaurant files.

**NEXT:** Develop PRIVATE UNNUMBERED PostgreSQL18 same-XID journal candidate that independently locks original Invoice+COGS posted receipts, R09 snapshot, current ZX signed allocation, actual G16 physical stock movements, all historical prior return/GL audit rows, fiscal policy and open accounting period. Verify source digest and signed line allocation at database authority (never trust client preview); ensure exact replay, tenant and wrong Owner denial, concurrent idempotency, paired journal atomic rollback after injected second journal fault. Tax correction/credit-note policy must be versioned and adopted before any real tax liability mutation; paid/refund cases demand independently verified settlement. All real posting, role EXECUTE, migrations, Production activation and refunds stay OFF.
