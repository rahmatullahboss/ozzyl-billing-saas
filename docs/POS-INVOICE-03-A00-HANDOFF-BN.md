# POS-INVOICE-03 — Secure Customer Invoice: A00 Integration Handoff
Date: 2026-11-15. GitHub Issue #47. Task branch: `task/pos-invoice-03-secure-digital-20261115`.
**SOURCE ONLY / no production deployment.** Base: latest reviewed `origin/main` at task creation, `31d8e757`.

## Independently verified foundation
Copied unmodified `src/customer-invoice-token.ts` and `tests/customer-invoice-token.test.ts`
from `task/electronics-showroom-emi-foundation-20261115`.
Local foundation tests: 2/2 PASS. Uses 32 bytes cryptographic randomness, canonical base64url,
SHA-256 of decoded bytes and timing-safe hash comparison. Never store or log plaintext tokens.

## Independent task-owned sources
- `src/customer-invoice-routes.ts`: injectable Fastify issue/reissue/revoke and public view.
- `web/PublicCustomerInvoice.tsx` and `web/customer-public-invoice.css`: mobile read-only
  bilingual customer viewer using existing `InvoicePaper`, existing Bengali-safe raster receipt
  and `instantTicketPdf`, print and PDF download. No customer login.
- `sql/candidates/pos_invoice_03_customer_shares.sql`: **candidate only**; A00 owns numbering,
  manifest and migration integration. Scoped hashed capabilities, RLS, expiry/revoke, access audit.
- `tests/customer-invoice-routes.test.ts`: synthetic injected HTTP tests, not live DB or Human UAT.

## API contract (not registered on main; A00 must wire)
- `POST /api/shops/:shopId/bills/:invoiceId/customer-link`, authenticated active membership;
  optional body `{ttlDays:1..90}`, default 30. Valid posted invoice only.
  Owner or creator cashier on the sale's Bangladesh calendar day.
  Atomic revoke previous active token and insert new hashed token. Returns
  `{url,expiresAt}` once; URL bearer is sensitive and should only leave via recipient-approved SMS.
- `POST /api/shops/:shopId/bills/:invoiceId/customer-link/revoke`, same authorization.
- `POST /api/public/customer-invoices/:shopId/view`, body `{token}`, no cookie required;
  generic 404 invalid/expired/revoked/cross-shop; strict field allowlist.
  Returns `{invoice,original,current,installments}` only on valid bearer.
  Response: no-store, noindex, no-referrer, IP-based rate limit 12/minute,
  successful-access audit (no token, IP, invoice details logged).
- URL form `/invoice/<shop-uuid>#<bearer>`. Fragment is not sent as part of HTTP URL,
  web proxy log or referrer. React viewer POSTs token in same-origin JSON body.
  No sequential invoice number in public route.

## REQUIRED A00 shared route + SPA integration
A00 owns `src/app.ts`, `web/main.tsx`, `src/migration-manifest.ts`, numbered SQL,
deployment and SMS worker:
1. Install reviewed schema through unique forward-only SQL filename and migration manifest.
   Verify migration checksum/replay, PG18 restricted app grants, FORCE RLS,
   two-shop negative probes and backup/recovery tenant-table manifest.
2. After Fastify cookie, helmet, origin/CSRF and `@fastify/rate-limit` hooks, but before
   SPA fallback, import and call `registerCustomerInvoiceRoutes(app,{scopedTx,
   authorize: async(req,shopId)=>{ const member=await requireShop(req,shopId);
   requireActive(member); return member; },appOrigin:config.appOrigin,
   schedule: verifiedEmiScheduleAdapter})`. Do not register before schema exists.
3. In `web/main.tsx`, lazy-load `PublicCustomerInvoice` for
   `/invoice/<shop-uuid>` before normal authenticated application dispatch;
   wrap component in existing `LanguageProvider`. Keep quick checkout unchanged.
4. Set `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow` and
   `Referrer-Policy: no-referrer` also on the public **HTML SPA fallback**,
   not only the JSON API. Do not load analytics on customer invoice route.
5. Only **after** successful sale database COMMIT, issue link and enqueue
   transactional sale SMS when recipient/verified phone, opt-in policy,
   provider approval and outbox encryption are certified.
   Never send during invoice transaction. SMS worker must treat full URL
   as bearer secret (encrypted pending message or issue just-in-time);
   never place URL, token or customer data in diagnostics.
6. EMI-01 owns immutable downpayment evidence and canonical installment schedule.
   Current adapter placeholder returns empty schedule until A00 wires verified
   shop-scoped plan/installment reads; tracked-order original downpayment is
   deliberately `null` rather than guessed from mutable invoice.paid_minor.
   Never activate EMI invoice SMS if required schedule evidence unavailable.
7. Keep refunds/returns and collected payments authoritative; no duplicate
   invoicing, payment writer, tax engine or financial posting introduced.
8. For browser PDF, verify real mobile Chrome/Android, large invoices, Bangla
   ligatures and print widths. Existing PDF unit tests are not device certification.

## Security / remaining gates
Review trusted production origin (HTTPS), all tenant and authenticated issuer checks,
app runtime SQL grants, database-access audit retention, access-rate policy and token handling.
The public view separates physical collections/refunds from internal exchange credit and excludes supplier costs, notes, customer phone/address, payment references,
cashier identity, refund reasons and internal IDs; original sale lines/prices remain unchanged.
A bearer link grants invoice read access until revoked/expired; send only to authorized recipients.
No SMS gateway call, live bill issuance, production DB, customer records or deployment in this task.

## Test evidence and disposition
- Baseline foundation token tests: 2 PASS, 0 FAIL.
- Focused token + injected Fastify security + existing PDF helper: 13 PASS, 0 FAIL.
- `npm run typecheck` PASS.
- `npm run build` PASS (TypeScript, Vite/Web and API bundle); standalone viewer esbuild bundle PASS.
- **SKIP (A00-owned):** native PG18 new migration integration, actual live RLS,
  full HTTP through registered shared app, actual customer-link issuance after sale,
  production HTTPS/noindex HTML fallback, SMS dispatch, real mobile PDF and Human UAT.
- No independent merge to main; no production deploy or external SMS.
