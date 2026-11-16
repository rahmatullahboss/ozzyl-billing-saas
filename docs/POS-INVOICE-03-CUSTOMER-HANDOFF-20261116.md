# POS-INVOICE-03 — Merchant link controls & Customer PDF / A00 handoff

Date: 2026-11-16
Repository: rahmatullahboss/ozzyl-billing-saas
Task branch: task/chatgpt-pos-invoice-03-customer-review-20261116
Base: integration/a00-electronics-showroom-20261116 at 44d1621d92f3fd9a98f0026da96c61801f163205
Source ownership: POS-INVOICE-03 merchant frontend and secure public projection.
No production deployment, live SMS, new billing engine or financial write.

## Source changes

- src/customer-invoice-routes.ts:
  - authenticated GET /api/shops/:shopId/bills/:invoiceId/customer-link/status returns NONE/ACTIVE/EXPIRED/REVOKED, issue/expiry/access count and canonical invoice status. Does NOT return raw URL/token/hash. Shop membership, owner or authorized creator, same-time policy and no-store/no-referrer/noindex apply.
  - Revoke of an existing link is allowed with authorization after invoice VOIDED or REFUNDED. New issue remains POSTED-only; no revivable/voided share.
- web/CustomerInvoiceLinkControls.tsx + CSS: owner order-detail merchant controls for new link issue, one-time copy, TTL, status, access timestamps and explicit revoke. An unknown network response to mutation blocks blind retries until user refreshes. Existing link cannot be reconstructed; reissue invalidates prior bearer URL.
- web/customer-invoice-link-policy.ts: pure POSTED/active client gate (server independently authorizes).
- web/TrackedOrders.tsx: gated merchant link controls behind VITE_CUSTOMER_INVOICE_ENABLED=true; default OFF. Shared POS checkout is untouched.
- web/PublicCustomerInvoice.tsx: removes bearer fragment from visible browser history after capture; existing POST body no-store/credentials omitted. PDF generates complete original/current/collections/adjustment/EMI information from server fields. Browser download; Capacitor Android uses existing private-cache Share Sheet helper, not new native module.
- web/customer-invoice-pdf.ts: multi-page bitmap A4 PDF via existing pdf-lib, preserves Bengali glyph rendering from Canvas, 20-page/12-MiB fail-closed limits; no invented transaction totals.
- tests/customer-invoice-customer-workflows.test.ts: focused status, revoke/refund/void permissions and historical PDF data tests; unchanged baseline security tests reused.
- browser-tests/invoice-customer-{harness.html,harness.tsx,spec.ts,config.ts}: 390 px read-only public viewer, bearer-fragment removal, real Chromium PDF download signature, owner link issue/copy/revoke and void lock.

## A00 integration / safety gates

1. Review latest A00 exact source and this isolated branch for collisions before non-force merge. This code assumes reviewed numbered migration sql/088_customer_invoice_shares.sql and its owner/tenant RLS grants remain unchanged.
2. Keep OZZYL_CUSTOMER_INVOICE_ENABLED and VITE_CUSTOMER_INVOICE_ENABLED false until migration/RLS/HTTTPS/owner-cashier tests pass. It must not load on standard checkout path. Public noindex/no-referrer HTML fallback is A00's responsibility.
3. SMS-04 is not production connected. Existing proposed SMS dispatcher has an issueInvoiceLink(tx,shopId,invoiceId) adapter hook, but A00 has not wired it or certified any provider. Do NOT send any SMS until customer verified recipient/explicit consent, approved sender/account, webhook receipt signatures, cost/segment caps and owner opt-in are evidenced.
4. Security collision: sql/088_customer_invoice_shares.sql has a partial unique unrevoked share per (shop_id,invoice_id). POS-SMS-04 requires a **non-revoking just-in-time link**, and existing hashed URLs are not recoverable. Reusing a merchant link token is impossible and auto-reissuing revokes a previously shared URL. A00 MUST resolve a safe forward-only multi-capability/token-issuance design and re-run PG18 tests before activating invoice URLs in SMS. Do not persist or log plaintext URLs in outbox. This is an explicit integration HOLD, not a silent fallback.
5. The public original payment snapshot may be null for tracked invoices; never infer downpayment from mutable paid_minor. Refunded and voided invoices retain original sale information and show current adjustment/refund state separately; cannot create a new link, but authorized merchant may revoke old one.
6. Real SMS gateway, real Android emulator/device printer, large Bangla PDF device rendering, signed APK and actual production HTTPS human UAT remain NOT TESTED. Chromium is a mocked API UI acceptance, NOT a live PG18 auth certificate.

## Verification

- npm run typecheck: PASS.
- Focused Fastify security tests + new status/PDF policy: 13/13 PASS.
- Chromium browser: 3/3 PASS (390 px, real generated downloadable PDF %PDF-, bearer fragment clearance, merchant issue/copy/revoke, void status).
- npm run build: PASS (frontend and Fastify esbuild).
- Real PostgreSQL 18 / auth role / native Android / provider: SKIP; A00 integration gate.
- Main merge and production: NOT DONE.

No second collection/invoice writer; no backend monetary calculation in browser; no live outbound message.
