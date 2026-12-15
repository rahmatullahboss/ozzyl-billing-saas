# GL-05AT-ZY — Real authenticated VAT-bearing G16 stock source acceptance in PostgreSQL 18

**Date:** 2026-12-15. **Roadmap:** GL-05 / TAX-01. **Base GitHub Main:** `929f13a8c5e45e9a52a2f05684f1a9545c7dc9e4`. **Branch:** `task/gl05at-zy-real-g16-vat-qa-20261215`.

**Status: MERGED / VERIFIED_LOCAL_POSITIVE_SOURCE ([PR #184](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/184), Main `d535e2574478e55288050a5a85ee80471630b1d8`) / PRIVATE UNNUMBERED SQL CANDIDATE, NOT_ADMITTED / NOT PRODUCTION.** This is the first synthetic **successful real G16 VAT source stock transaction**, beyond the earlier compile-only GL05AT-ZX PR #183. It does not adopt any statutory VAT Return rule, authorize financial posting, issue a statutory credit note, certify independent settlement or install Production SQL.

## Exact source correction following real PostgreSQL 18 runtime failures

The original GL05AT-ZX compile/default-OFF test correctly denied unauthorized calls, but its positive write path had never been executed. Real authenticated owner/app POS tests exposed three genuine defects, now corrected in the **existing unnumbered candidate only**:

1. Restricted `ozzyl_g16_bill_poster` had SELECT on eight original `invoice_tax_snapshots` columns, but function uses `SELECT * INTO ... %ROWTYPE`; the immutable `created_at` column had not been granted. Extended *column-limited* role SELECT to `created_at`, without granting normal `ozzyl_app` tax SELECT or any UPDATE/DELETE.
2. New source preflight used table alias `l` conflicting with its declared unassigned `l record` PL/pgSQL variable. Changed that query alias to `li` only (no altered business meaning).
3. Refund-exclusion preflight similarly used alias `f` colliding with an unassigned `f record`; changed to `rf`.
4. A client-provided `vatCreditMinor`/alternate net or rate field now explicitly raises `G16_VAT_RETURN_CLIENT_TAX_OVERRIDE_FORBIDDEN`. VAT and Revenue remain computed exclusively from the protected R09 original snapshot and cumulative quantity.

The canonical SQL236/SQL247 G16 return writer, SQL248 trusted caller guard, existing migration manifests and production roles remain unchanged. The correction is guarded as source-only, not numbered.

## Real same-transaction G16 source acceptance

New `tests/gl05at-zy-vat-g16-positive-pg18-fixture.ts` called only with `GL05AT_ZX_LOCAL_QA=YES GL05AT_ZY_LOCAL_QA=YES` inside `scripts/gl05ai-partial-money-pg18-qa.mjs`:

- Disposable **canonical 335-migration PostgreSQL18** database, real `ozzyl_app` authenticated Owner token and ACTIVE synthetic G16 shop.
- A separate synthetic shop with valid branch, SALEABLE inventory location, product and original `CUTOVER` opening evidence; physical/source stock begins at **5 PCS**.
- Original invoice `tracked_order=true`, one product line quantity **2**, gross/net Revenue **200 minor**, R09 EXCLUSIVE tax snapshot VAT **20 minor** at 1,000 bps, invoice total **220 minor**, paid **0**. Normal G16 `RESERVE` and `HANDOVER` functions run through app login and commit; physical source declines to **3 PCS**.
- Synthetic shop's candidate VAT policy is **explicitly enabled for this isolated test only**. Candidate function EXECUTE temporarily granted to `ozzyl_app` only in disposable test DB and revoked after success/denial checks; **Main source and Production never grant this**.
- Two independently created G16 Return documents with same-custody owner, each **1 received, inspected and fully restockable PCS**, each 110 minor of signed source credit. The NEW candidate G16 source writer executes successfully against actual PostgreSQL triggers and app login, inserts linked `invoice_order_partial_return_lines` and immutable `g16_vat_partial_return_allocations_candidate` evidence **Revenue 100 / VAT 10** per document. First result `allReturned=false`; second `allReturned=true`. Two RETURN stock movements +2 PCS bring global and location physical balances back to the original **5**, no residual reservation.
- Three independent denied same-XID attempted Return documents: forged document credit **109** instead of computed 110; client-supplied `vatCreditMinor=999`; received but non-restockable item. Every denial rolls back its new document/source/stock movement; the existing one valid allocation and then second valid Return remain intact.
- Both candidate Return receipts explicitly say `taxAdjustmentPosted=false`, `independentRefundSettlementVerified=false`, `canPostJournal=false`. No GL journal, tax liability posting, external refund or merchant transaction was created by the candidate. The synthetic test's granting authority is not an adopted statutory policy.

**Actual acceptance command:**
`env -u CI GL05AT_ZX_LOCAL_QA=YES GL05AT_ZY_LOCAL_QA=YES GL05AL_LOCAL_QA=YES node --import tsx scripts/gl05ai-partial-money-pg18-qa.mjs`

Returns **335/335 canonical migrations applied + 335/335 replay**, `GL05AT_ZX_CANONICAL_PG18_COMPILE_DEFAULT_OFF_PASS`, `GL05AT_ZX_REAL_OWNER_G16_DEFAULT_OFF_DENIAL_PASS`, `GL05AT_ZY_REAL_G16_VAT_STOCK_RETURN_SOURCE_PASS`, `GL05AL_CANONICAL_PG18_SCHEMA_AND_ACL_PASS` and `GL05AI_CURRENT_PG18_REPLAY_ROLE_RLS_TENANT_READBACK_PASS`. TypeScript `tsc --noEmit` PASS and source contract tests **4/4 PASS**. All this data and authority existed only in a disposable local QA database.

## Still blocking an actual financial release

- Versioned **statutory VAT correction/credit note policy**, independently signed tax allocation and cross-period rules; the test uses a synthetic policy ON, not an adopted real Shop option.
- A genuine merchant end-to-end case, at least two tenants, concurrency and replay/digest/canonical invoice source reconciliation for VAT-bearing partial returns; the current test proves a narrow single-tenant one-line two-doc source path.
- Separate private Owner-authorized **Revenue debit + Tax Liability debit / Accounts Receivable credit** journal and restored COGS/Inventory asset journal, with balanced immutable receipts, post-period approval and replay.
- Authenticated Cash/Bank/Mobile provider settlement, documented refund amounts, refund-bearing VAT return source, damaged/serial/pharmacy/multi-line/mixed Stock pathways, original payment journal evidence and operation authorization. Nothing here certifies external payment settlement.
- No numbered migration, app role EXECUTE grant, runtime HTTP writer or production deployment is authorized by this source-only branch. **GL-05 overall remains PARTIAL.**

## Independent post-merge Production read-only safety check

Production app image `ozzyl-billing:rest09h-web-c2ed2e-20261215` and PostgreSQL container **healthy**; no GL-05 VAT writer installed/deployed by this source-only PR. Live `node scripts/gl05x-readonly-live-source-inventory.mjs` **PASS**: 16 invoices, 1 original SALE movement, **0** Return movements, **0** booked sale COGS, GL journals or audits, **0** Partial Return docs or Refund/payment payouts; app cannot directly post original COGS and cannot INSERT GL journal; no merchant VAT Return source is present for real posting acceptance. Independently, `node scripts/a00-audit-backup-freshness-readonly.mjs --require-paired-media` **FRESH_DB_MEDIA_RESTORE_MARKER PASS** (encrypted R2 DB+media isolated restore evidence), disk guard **HEALTHY** with 86.9 GiB free (6.13% > minimum 5%). GitGuardian on PR #184 **PASS**. None of these read-only checks activates finance mutation, government VAT correction acceptance or external cash/bank/mobile refund proof. Full GL-05 remains PARTIAL.
