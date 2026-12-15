# GL-05AT-TX — Private Partial Return evidence from one read-only snapshot

Date: 2026-12-15. Base: verified Main `12f07e481efd4baa4da5fbb9aaa4794abb77df15`.
This is a **source-only private SQL and strict payload-verifier candidate**, not a new G16 billing/return workflow or approval for an accounting journal.

## Motivation

GL05AN's recorded due review and GL05AS original tax snapshot review are intentionally separate; GL05AT replays canonical G16 per-line return credit. Treating arbitrary output from different transactions as a certified partial-return source is unsafe. The normal app role cannot execute the GL05AS private tax function, and mere grant of SELECT on `invoice_tax_snapshots` would violate the existing access boundary.

## Implementation

- `sql/candidates/gl05at_tx_private_partial_credit_bundle_UNNUMBERED.sql`: migration-owner-only `g17_private_partial_credit_bundle(shop,invoice)`, `SECURITY DEFINER` with fixed `pg_catalog,public` search path; requires a verified Owner bearer session, matching `app.shop_id`, actual `transaction_isolation='repeatable read'` and `transaction_read_only='on'`. Calls the **GL05AS private original-tax evidence function inside the same SQL statement** and returns bounded arrays of invoice lines (1–100), partial documents (1–50) and partial lines (1–500), all shop/invoice scoped. An orphan return line, wrong tenant or invoice scope, missing original tax proof or exceeded cardinality aborts the operation. Malformed or forged bundle fields are independently blocked by the pure verifier. The result includes only accounting amounts, identifiers and timestamps; it does **not** include customer contact/PII. No tax split, GL posting, stock write, direct cash disbursement or refund settlement is authorized.
- Execution from `ozzyl_app` or PUBLIC remains revoked. This **unnumbered candidate** is not in migrations, not installed in Production and not callable through an app API route. A future dedicated migration-owner review must verify function ownership, PostgreSQL RLS and Owner transport before enabling privileged readback.
- `src/retail/gl-partial-return-private-bundle.ts`: strict **pure payload** validator. Rejects unexpected fields, forged scope, false posting flags, missing/extra arrays, and invalid original tax evidence. Replays GL05AT canonical credit against caller-provided GL05AN recorded due and GL05AI money evidence. This pure verifier cannot establish that external caller-provided GL05AN/AI summaries came from the same database transaction: **future actual integration must acquire those summaries under the identical Owner-authorized read-only transaction**. No runtime endpoint is added.
- For verified tax-free originals: returns `REPLAYED_NOT_POSTED`; for tax-bearing originals: `TAX_ALLOCATION_HOLD`, no revenue/VAT split. Any uncertain source returns `BLOCKED`. All cases preserve `canPostJournal:false`, `taxAllocationMinor:null`, `refundSettlementVerified:false`.

## Exact QA

- `node --import tsx --test tests/gl05at-tx-private-bundle.test.ts`: 6/6 PASS, including tax-free replay, taxed hold, forged/PII/tenant/amount, absent records and unsafe privileges.
- `env -u CI node scripts/gl05at-tx-private-bundle-pg18-qa.mjs`: isolated `postgres:18`, random disposable container, `--network none`, no port mapping, random owner test session. **GL05AT_TX_ISOLATED_PG18_PASS**. Checks actual SQL execution, valid taxed and legacy tax-free sources, Owner-only role, tenant context, required RR/read-only isolation, absent app role privileges, orphan line, forged original tax/payment and document scan overflow. PG18 bootstrap race was handled in harness by waiting for the final post-initdb server. All disposable data are discarded; Production untouched.
- GL05AN/GL05AS/GL05AT/GL05AT-TX combined tests: **30/30 PASS**. Full `tsc --noEmit`: **PASS**; `npm run build` (Web and API): **PASS**. Source diff check PASS. No numbered migration added, no Production financial writes and no release.

## Not yet certified

1. **Tax-bearing partial returns**: the currently deployed canonical G16 partial-return money writer requires `gross minus discount = invoice total`; therefore it does not independently certify how VAT should be split from a partial credit. Never infer VAT from a recorded refund or split an already-posted taxable invoice without a signed policy and immutable line evidence.
2. **Cross-reader transaction wiring**: GL05AN due and GL05AI money summaries are not yet obtained through the private owner transport in this bundle; until they are, even a matching JSON payload is *not* journal authority. The normal app cannot execute this function, deliberately.
3. **COGS, AR and refund journals**: GL05AM private physical COGS writer, compensating Revenue/Tax/Receivable journal, closed-period/idempotent reconciliation and independent bank/cash/mobile refund settlement remain separate blocked gates.
4. REST-09 PR #156 reserves canonical SQL343–348. No numbering conflict or schema modification is introduced.

**Release status:** merged source candidate only if its PR passes. Production GL05AN read-only app and PostgreSQL service remain unchanged.
