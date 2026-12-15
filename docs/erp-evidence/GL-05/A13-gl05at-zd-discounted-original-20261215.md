# GL-05AT-ZD — Source-locked discounted zero-VAT multi-line Partial Return

**Date:** 15 December 2026. **Roadmap:** GL-05 / A00 Finance. **Base:** Main `a3fb9c8c621ff36d556c282b1e1103eac1247b3d`, after [PR #173](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/173). **Status:** MERGED / VERIFIED_LOCAL, PRIVATE/UNNUMBERED SQL CANDIDATE ([PR #174](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/174), verified Main `1322855ebfe3509d211cb1eae67cb96e4275312c`); no Production financial posting.

## Contract

The existing installed G16 partial return writer `sql/236_agent6_forward_agent6_g16_manual_partial_refund_select_successor.sql` allows a **discounted zero-tax** tracked invoice when `gross_total - invoice_discount = invoice_total`. For every invoice line sorted by `(line_no,id)`, its canonical line net is `floor(original_line_gross * invoice_total / gross_total)` except the last, which receives the exact residual. The return credit for any line/document is then the change in its cumulative floored line net, not a percentage of the document's total.

The existing `sql/candidates/gl05at_zr_zero_tax_partial_revenue_pair_UNNUMBERED.sql` was expanded accordingly:

- Match bounded original gross and discount to the immutable original invoice total, preserving safe-integer caps.
- A **zero discount** retains prior single/multi-line behavior.
- A positive discount requires every original invoice line's `line_no` witness. Replays original G16 ordering and residual-last-line allocation and computes per-line cumulative credit for each Partial Return.
- Enforce exact document header credit equals all original-line credits, 100 original lines max, 50 documents max, 50 distinct lines per document and 500 return lines overall.
- Keep *zero VAT* only, original paid amount 0, no original payment rows, recorded refunds, full/mixed return, exchange, damaged, serial or pharmacy batch. All positive-return lines must be completely restocked with proven original simple PCS physical COGS. Tax/VAT-bearing originals remain ineligible.
- Verify original booked Invoice+COGS journal receipts, historical COGS proof, tenant, account/period and immutable audit. Post COGS-to-Inventory Asset and Revenue-to-AR compensating journal in the **same PostgreSQL transaction**. Idempotency and source receipt replays remain required; normal app role never gets finance-writer EXECUTE.

## Real PostgreSQL 18 synthetic evidence

The existing `tests/gl05at-zm-multiline-pg18-fixture.ts` now runs **two complete isolated scenarios** after the unchanged GL05L baseline:

| Original gross | Discount | Original net | First return | Second return | Returned COGS |
| --- | ---: | ---: | ---: | ---: | ---: |
| 401 + 399 | 0 | 800 | 399 (200 + 199) | 401 (201 + 200) | 40 + 40 |
| 401 + 399 | 10 | 790 | 394 (197 + 197) | 396 (198 + 198) | 40 + 40 |

For the discounted case the effective G16 line nets are 395 and 395, with the residual assigned to the last original line. Each original invoice is source-verified and its Invoice/COGS journals actually posted inside a disposable PG18 transaction; two Partial Return document COGS and Revenue/AR journal pairs are posted, audited, exactly retried, then rolled back in full. Injected failure of a Revenue/AR journal after tentative COGS journal insertion leaves zero stranded COGS. Negative cases cover corrupted earlier line credit, missing `line_no` on a discounted source, altered original discount, tax-bearing snapshot and cross-tenant call.

`tests/gl05l-cogs-post-pg.integration.test.ts` adds `line_no` only to the synthetic fixture and gates this scenario under `GL05AT_ZD_LOCAL_QA=YES`. `scripts/gl05at-zr-private-zero-tax-pg18-qa.mjs` requires exact zero-discount marker `GL05AT_ZM_MULTILINE_ATOMIC_SPLIT_399_401_PASS` **and** discounted marker `GL05AT_ZD_DISCOUNTED_MULTILINE_ATOMIC_SPLIT_394_396_PASS`. Docker database is random, disposable and bound only to localhost; production/external URLs are refused.

**Executed tests:** `env -u CI node scripts/gl05at-zr-private-zero-tax-pg18-qa.mjs` **PASS**; `./node_modules/.bin/tsc --noEmit` **PASS**; `git diff --check` **PASS**.

**NO release approval is implied:** SQL file still unnumbered and unregistered, no production permission/endpoint, no live merchant data, no finance posting or settlement. The G16 writer still rejects tax-exclusive invoices that contain VAT; VAT allocation, originally paid/recorded-refund source journals, external bank/cash/mobile settlement, mixed/serial/pharmacy returns and genuine merchant acceptance remain open. No Production state is changed by this development.

## Independent post-merge Production read-only audit

The deployed application remains `ozzyl-billing:rest09d-9fc5db-20261215`, `healthy`, with no changed Production runtime or journal posting permissions. `node scripts/gl05x-readonly-live-source-inventory.mjs` PASS: 16 invoices, 1 original SALE movement, **0** Return movements, **0** posted GL journals or GL audits, **0** Partial Return docs/refunds/payouts, app journal INSERT=false, app original COGS EXECUTE=false. Backup paired encrypted R2 DB/media restore evidence `FRESH_DB_MEDIA_RESTORE_MARKER` PASS; storage 98.45 GiB free (6.95%, >=5%). GitGuardian PR #174 security check PASS. No Production SQL applied and no live data changed. This audit does not imply that private financial journals are ready for merchant activation.
