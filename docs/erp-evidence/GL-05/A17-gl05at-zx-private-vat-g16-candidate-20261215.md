# GL-05AT-ZX — Restricted VAT-bearing G16 Partial Return source-writer candidate

**Date:** 2026-12-15. **Roadmap:** GL-05 / TAX-01. **Branch:** `task/gl05at-zx-vat-g16-private-writer-20261215`. **Base GitHub Main:** `7e2379bb57fddd239ed6165daffd8b72f0b1cb0e`.

**Verdict: COMPILE_VERIFIED_LOCAL / DEFAULT_OFF / NOT ADMITTED.** This is an **UNNUMBERED private SQL candidate** only, not a Production migration, live API, authorized VAT policy, tax liability posting or external settlement. The full authenticated G16 stock/return success transaction **has not passed** in this candidate. Never label it transaction-ready or complete merely because its SQL compiles.

## Scope of the candidate

`sql/candidates/gl05at_zx_g16_vat_partial_source_writer_UNNUMBERED.sql` defines a NEW function `public.g16_apply_original_vat_partial_return_candidate(shop,invoice,return,actor,session,epoch,shift,items)` without changing or re-granting the installed `public.g16_apply_original_partial_return`. The cloned custody/stock body incorporates canonical SQL236's last original writer and the FOUR actual SQL247 Pharmacy source patches so its historical dependency does not inadvertently regress. The new function itself explicitly rejects pharmacy, serial, bundles, variants, packs, cross-branch, undelivered/uninspected/nonrestockable returns and all refund-bearing cases. Original tracked goods must be completely delivered simple PCS, with zero outstanding reservation and an active same-branch source location.

The underlying R09 original `EXCLUSIVE` tax snapshot must match invoice total, original discount, original line gross, exact policy version, rounded VAT, positive VAT and source identity; the new source calculates deterministic line net after discount, separately apportions VAT per original invoice line using last-line residual, and computes per-return net+VAT as the difference between cumulative floored quantity allocations. It does not accept a client-supplied VAT amount. A signed document line retains the full credit, and an independent candidate-only immutable allocation row records net credit, VAT credit, total, actor, tax snapshot digest and original version. For repeated returns both the historical signed line sources and the candidate allocation rows must match the cumulative source bidirectionally before allowing a later event.

**No tax policy is adopted.** Candidate-only per-shop `g16_vat_partial_return_policy_candidate` defaults to `enabled=false`, and an explicit algorithm/version/authorization is required even to enter its guarded writer branch. Candidate allocation UPDATE/DELETE is blocked by a PostgreSQL trigger. The candidate returns `taxAdjustmentPosted:false`, `independentRefundSettlementVerified:false`, `canPostJournal:false`. It does not insert any GL journal, tax credit note, cash payout, bank transfer or payment settlement.

The function owner is the existing **NOLOGIN `ozzyl_g16_bill_poster`** restricted role, not a general postgres superuser. `ozzyl_app` remains excluded from poster membership and has **no EXECUTE** on this candidate. The poster has narrowly scoped SELECT of original invoice tax snapshot columns and SELECT+INSERT of candidate-only evidence, with FORCE row-level-security on its new tables; no app direct evidence/policy SQL grants. No Production role or table permission is changed. No migration number or manifest entry is reserved.

## Evidence actually executed on isolated PostgreSQL18

In `scripts/gl05ai-partial-money-pg18-qa.mjs`, optional `GL05AT_ZX_LOCAL_QA=YES`:

- Full latest canonical migration manifest: **335/335 apply, 335/335 replay** in disposable PostgreSQL 18. The ORIGINAL installed G16 partial-return function's `pg_get_functiondef` digest is identical before and after loading the private candidate.
- The candidate **compiles** on full exact schema, and has correct `SECURITY DEFINER`, restricted `ozzyl_g16_bill_poster` owner/search path, no app membership/EXECUTE, no app direct policy/evidence privileges, two FORCE-RLS tables with poster-only columns/operations, policy `enabled=false`.
- Immutable candidate allocation UPDATE and DELETE rejected `23514`; anonymous source writer invocation denied `42501`.
- A **REAL authenticated original G16 Owner session**, ACTIVE synthetic G16 authority and original tracked invoice in that disposable DB were used to prove the disabled VAT policy denies a proposed return **with `G16_VAT_RETURN_POLICY_NOT_ADOPTED`**. A temporary `ozzyl_app` EXECUTE permission existed only inside the isolated synthetic DB to exercise the denial; it was **REVOKED**, and the ACL was checked again. Synthetic G16 authority was cleaned up so the original GL05AI readback regression remained unchanged.
- Existing GL05AL original source lock/ACL, cross-tenant, original GL readback and half-journal checks PASS, no Production mutations.
- `node --import tsx --test tests/gl05at-zx-g16-vat-private-candidate-contract.test.ts`: **4/4 PASS** static source and policy/ACL/credit/unsupported-scope checks. `./node_modules/.bin/tsc --noEmit`: **PASS**.

**Important unverified aspects:** Actual *successful* G16 VAT-return stock/custody transaction, concurrency, SQL248 top-level trusted statement and trigger compatibility, chart period/posting, signed VAT credit-note document, role-scoped future policy setter with consistent locking, special serial/pharmacy returns, statutory VAT/Mushak policy, independent Cash/Bank/Mobile disbursement and end-to-end merchant acceptance have NOT been demonstrated. A new positive G16 PG18 E2E harness and versioned tax approval are required before a future numbered migration/production deployment. No financial claim is inferred from the synthetic default-OFF result.

## Exact release safety

Keep private VAT/G16 posting OFF. Do not number/install this SQL, grant normal app EXECUTE, change Production schema, override original SQL236/SQL247/SQL248 checksums, allow a public VAT return UI action or manufacture a sale/return journal without separate reviewed evidence. Main merge is source-only development, not merchant release.
