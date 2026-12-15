# GL-05AT-ZP — Tracked recorded payment and refund-free Partial Return journal proof

**Date:** 2026-12-15. **Roadmap:** GL-05 / A00 Finance. **Base GitHub Main:** `3b29bb65c6aae8b5c752484a9239ff816009daa3`. **Branch:** `task/gl05at-zp-paid-no-refund-20261215`. **State: VERIFIED_LOCAL / PRIVATE, UNNUMBERED SQL CANDIDATE; NOT LIVE FINANCIAL POSTING**.

## Actual source gap

The existing restricted GL263 `g17_post_recorded_payment_engine` explicitly accepts only `tracked_order=false`. It cannot be reused to book a `tracked_order=true` original payment and should not be widened silently. G16 currently permits a Partial Return with a previously collected amount only where the net receivable after credit is **at least** that amount or there is a correctly recorded refund. This candidate covers **previously paid but refund-free** simple PCS Partial Returns; it does NOT cover any recorded or external refund, bank transfer, confirmed cash handover, VAT, serial, pharmacy or mixed custody.

## Two new source-only contracts

1. `sql/candidates/gl05at_zp_tracked_recorded_payment_private_UNNUMBERED.sql` defines **new** private, Owner-scoped `g17_post_tracked_recorded_payment_private(shop,payment)`. Adapted from GL263 but **not** replacing it, requires posted/audited `TRACKED_INVOICE_ISSUED`, active Owner session and exact shop GUC, source payment/branch/total/date/revision consistency, no correction/return/refund and a valid CASH / MANUAL_BANK / MANUAL_MOBILE method. Writes an immutable, audited **recorded-clearing ASSET DEBIT / original Receivable ASSET CREDIT** entry with distinct `TRACKED_PAYMENT_RECORDED` source and `<invoice>:<payment>` source ID. Correct payment source hash/receipt, chart/fiscal revision, exact retry and tenant isolation are required. **This is an operational recorded payment journal, NOT independent bank/mobile settlement or verified external cash count.** `REVOKE ALL ... FROM PUBLIC,ozzyl_app`, no numbered migration, no normal-app grants, no HTTP API.
2. The already private `gl05at_zr_zero_tax_partial_revenue_pair_UNNUMBERED.sql` now accepts an original **nonzero** paid amount provided every invoice payment has an exact independently audited `TRACKED_PAYMENT_RECORDED` immutable journal matching its amount, method, time, source/branch, original AR account and source receipt. Explicitly rejects payment-journal orphans, missing journal/audit, source drift, correction, unbalanced original invoice payment history, more than 100 payment records and **credit in excess of original unpaid Receivable**. For the first and later documents it enforces `total_credit <= original_invoice_total - original_paid` (no recorded refunds permitted) before any COGS/Revenue journal call. Includes sorted immutable original payment journal receipts in the new `GL_DB_TRACKED_PARTIAL_ZERO_TAX_REVENUE_V2` digest. Both private COGS and discounted/non-discounted Revenue debit / AR credit are posted and exactly replayed atomically. Legacy zero-payment scope continues to work.

## Synthetic PostgreSQL 18 evidence

A synthetic, original tracked two-line invoice totals **800** (401+399, zero VAT), paid amount **200** is recorded with the original invoice source, then the original Invoice+COGS pair is posted, then `g17_post_tracked_recorded_payment_private` creates the exact original **200** recorded-clearing debit/AR credit. The **first Partial Return credit is 399**, and remaining AR = **800−399−200 = 201**, so a separate immutable Revenue/AR 399 and Inventory/COGS 40 journal pair can be posted and replayed. All source, stock, payment, journal and audit rows are in a disposable local PostgreSQL18 database and rollback.

Negative acceptance: payment amount changed without GL receipt, extra source payment missing its audited journal, retroactive payment writer after return, tampered first Return credit, VAT-bearing original, foreign shop, invalid ACL, and a separate **paid 500** invoice that tries to return 399 leaving receivable 401 (below original 500 recorded payment). The latter is rejected with **no orphan COGS or Revenue journal**. Previous zero-payment non-discounted (399+401) and discounted (394+396 after original discount 10) regressions remain required, including injected Revenue failure that rolls back COGS.

## QA executed

- `env -u CI node scripts/gl05at-zr-private-zero-tax-pg18-qa.mjs`: **PASS** (baseline and all ZM/ZD/ZP synthetic PG18 paths, distinct ZP positive and over-credit reject markers, tracked payment normal-app EXECUTE denied).
- `env -u CI GL05AL_LOCAL_QA=YES node --import tsx scripts/gl05ai-partial-money-pg18-qa.mjs`: **335/335 canonical migrations apply + 335/335 replay PASS**, private GL05AL source lock/access checks, tenant/RLS and half-journal denials PASS. Disposable fixture only.
- `./node_modules/.bin/tsc --noEmit`: PASS. No change to Web/API route, user-facing Owner UI, registered migration manifest or live Production.
- Any historical GL05AT read-only regression not rerun is reused only for *unchanged* GL05AN/AS/AT/TX/RS file hashes and explicitly NOT described as a new exact-main suite.

## Still blocked from Production activation

Canonical source/SQL admission, Owner-privileged app/API transport, actual merchant opening/original/recorded payment receipts and real bookable multi-shop data are absent. VAT-bearing G16 Partial Returns cannot safely use the current G16 gross-discount equality and require versioned fiscal correction. Refund-bearing/mixed payment cases need separate refund recording, external cash/bank/mobile settlement evidence and compensating clearing journals. No automatic GL posting/merchant payout/privileges are activated by this candidate or its merge.
