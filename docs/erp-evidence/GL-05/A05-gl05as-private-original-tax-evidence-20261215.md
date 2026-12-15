# GL-05AS — Private original invoice tax evidence, partial returns

Date: 2026-12-15. Base Main: `914fc843930b130871f4315259b605a0792ae49a`. Continues the deployed GL05AN **read-only** recorded due review; does not reimplement booking, return processing, original COGS receipt or GL05AL/AM candidate.

## Implemented

- `sql/candidates/gl05as_partial_original_tax_private_UNNUMBERED.sql`: **migration-owner-only** `g17_private_partial_original_tax_evidence(shop,invoice)`. Returns a bounded, shop-scoped **original** invoice/tax snapshot attestation; checks live owner session, `app.shop_id`, tracked posted lifecycle, 1–50 partial-return documents, no mixed full-return/orphan refund, original payment sum and correction absence, 1–1000 positive bounded invoice lines, canonical discount/net/gross, one-or-zero original tax snapshot, exact exclusive-rate rounding, original total parity. Rejects null lifecycle, duplicate tax evidence and malformed source. `SECURITY DEFINER`, fixed search path, `REVOKE ALL` from PUBLIC and `ozzyl_app`. Function is **not installed in Production** and not in manifest.
- `src/retail/gl-partial-original-tax-proof.ts`: pure strict verifier for owner-private readback vs existing GL05AN app-safe original fields and supplied shop/invoice identity. Invalid or unexpected payload fields, changed source money, cross-tenant claim, impossible rate/rounding, missing snapshot mismatches and overflows block. Verified evidence returns `MATCHED_NOT_ALLOCATED` with `canPostJournal:false`, `taxAllocationMinor:null`, `refundSettlementVerified:false`, `taxAdjustmentPosted:false`. **No app API route** is added and protected snapshot is not exposed to the generic app role.
- `tests/gl05as-private-original-tax-proof.test.ts` and `scripts/gl05as-private-tax-pg18-qa.mjs` cover original taxed/legacy zero-tax, forged amount/tax, extra PII, duplicate snapshot, null lifecycle, cross-tenant and wrong tenant GUC, anonymous and generic app role denial. PostgreSQL 18 fixture is created as a random throwaway Docker container with `--network none` and no published port; test DB and randomized auth token destroyed afterward. Source checks forbid external PG endpoints.

## Test evidence

- `node --import tsx --test tests/gl05as-private-original-tax-proof.test.ts`: **6/6 PASS**.
- `env -u CI node scripts/gl05as-private-tax-pg18-qa.mjs` in local pcare workspace: **GL05AS_ISOLATED_PG18_PASS**. The command unsets only the inherited local harness CI marker; built-in Production and external-target rejection remains.
- `tsc --noEmit`: **PASS**.
- Installation, migration, grants, app runtime, financial rows, Production data and posting permissions: **no changes**.

## Deliberately deferred

1. Obtain independent tax liability/credit adjustment policy, including per returned line, discounts and exact rounding, and tie to immutable original issuance + return line evidence.
2. Integrate an explicitly authenticated readback path only after separate migration/privilege review; never grant `SELECT` on protected table or blanket `EXECUTE` to normal app.
3. Complete GL05AM physical COGS writer admission, compensating AR/Revenue/Tax journal, actual cash/bank/provider settlement proof and double-entry/reporting parity in isolated PostgreSQL 18; no premature live posting.
4. Respect REST-09 reserved migration numbers 343–348. No competing numbered migration or Production database change.

**Status:** source-only private financial verification candidate. Not a release certificate or tax compliance signoff.
