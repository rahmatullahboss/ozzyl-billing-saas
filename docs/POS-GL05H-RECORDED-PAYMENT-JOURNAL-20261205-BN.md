# GL-05H — Canonical Recorded Payment Posting Engine (restricted)

**Date:** 2026-12-05. **Repo:** `rahmatullahboss/ozzyl-billing-saas`. **Base Main:** `3ce11cfa7503e6ef0d5f4a49e65b7207634b0c0d`. **Branch:** `task/gl05h-payment-source-engine-20261205`.

## Implemented

GL263 `sql/263_gl_recorded_payment_post_engine_restricted.sql` adds an owner-socket-only PostgreSQL function `g17_post_recorded_payment_engine(shop_id,payment_id)`, with **no grant to `ozzyl_app` and no HTTP route**. This is an internal engine, not active automatic posting.

The engine accepts a uniquely identified positive, originally recorded CASH, MANUAL_BANK, or MANUAL_MOBILE collection, exact recorded/issued dates, same-tenant invoice with a posted, audited `INVOICE_ISSUED` journal, original recorded-payment aggregate equality, and no void, tracked order, refund, partial return, or payment correction. The credit **must match the original booked receivable Account ID**, independent of later account renames; an Owner cannot re-map the credit to another AR and silently misstate totals. The debit is the current separately mapped *recorded clearing* Asset, **never a verified bank settlement or physical drawer total**. Latest shop Account Mapping account revision, original canonical source ID and source digest, signed Owner role and app session, fiscal revision and open-month database guard must all match.

One immutable journal plus one immutable `gl_journal_source_audit` receipt is inserted atomically; exact retry returns the same journal receipt, changed canonical payload conflicts. Existing GL257 tenant, balance and historical snapshot invariants are reused. No generic journal insert or revision bypass.

**Not included:** normal POS app execution, payment provider settlement verification, actual drawer proof, opening source eligibility, inventory/COGS, return/refund/exchange accounting and correction/reversal handlers. These are real source dependencies before claiming full Accounting automation, not additional external certification gates.

## Independent tests

- Native isolated PostgreSQL 18 GL252–GL263 and manifest: **6/6 PASS**. Synthetic original invoice posting + payment journal + audit + exact replay, separate clearing and original AR account; cross-tenant and generic-app denial; changed payment method conflict; original AR mapping alias rejection; refund and absent original invoice journal rejected; missing/closed period rejected; original restricted invoice engine remains covered.
- Payment and invoice source validators, isolated PostgreSQL reader, posted-journal projections: **20/20 PASS**, **0 skipped**.
- `npm run typecheck`: PASS.
- No actual merchant financial data modified, no production app role executable function created. Add live release evidence only after checksum-verified admission and independent app inspection.
