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
- No actual merchant financial data modified, no production app role executable function created.

## Production release evidence
- Feature source `f203f7a1a789c3704e9e86596be835ad9ae8f7bf` merged nonforce to Main. Docker Web/API build PASS, image `ozzyl-billing:gl05h-payment-f203f7a1-20261205`. Independently inspected exact revision and healthy state.
- Owner-socket `GL263_ADMISSION_DRY_RUN_PASS` and `GL263_ADMISSION_PASS`: SQL SHA256 `45266b2d899fd2e33e976c27b6c5d9389ea04d910e46e6a317d22c5f25b6d38e`, prefix receipts **248/248** unchanged and **249/249** after, old source audit empty, FORCE RLS, generic app DML and both invoice/payment engine EXECUTE denied, PostgreSQL container unchanged.
- Image `GL05H_PAYMENT_IMAGE_DRY_RUN_PASS`, `GL05H_PAYMENT_IMAGE_RELEASE_PASS`, `GL05H_PAYMENT_IMAGE_ALREADY_LIVE_PASS`: 34 prior Compose overlays retained, app image only changed, recovery evidence reused, public Storefront parity and anonymous owner report HTTP401. Live app healthy. No merchant posting performed.
- Canonical `ops/releases/gl05h-payment-f203f7a1.image.yml`, stable byte-identical `/data/pos/ozzyl-gl05h-payment-f203f7a1-release.yml`, guarded `scripts/gl05h-gl263-owner-socket-admission.mjs` and `scripts/gl05h-payment-image-only-release.mjs`. Prior release image preserved for rollback.
- Android shared UI/native source unchanged since debug v32; no new APK required. **This restricted function is installed but unavailable to the normal POS app.**
