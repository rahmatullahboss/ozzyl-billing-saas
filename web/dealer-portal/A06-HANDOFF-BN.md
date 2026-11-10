# Agent 06 — Dealer Portal read-only source handoff (2026-11-08)

**Owner:** ChatGPT implementing A06 scope as requested.
**Repository:** rahmatullahboss/ozzyl-billing-saas
**Branch:** task/dealer-program-v1-a06-portal-20261108
**Source base:** A00 isolated SHA `7d726e719bdcbc70c50d549d40c001831fbe2eba`.
**Verdict:** COMPONENT SOURCE ONLY — **NO-GO to enable dealer portal**, no main merge/deploy.

## Delivered owned files

- `web/dealer-portal/dealer-portal-api.ts`: same-origin, no-store, read-only, allowlisted A03 Dealer GET endpoints; strict response shape and reject leaked POS/customer/sales fields.
- `web/dealer-portal/DealerDashboard.tsx`: authenticated dealer session scope, minimal own-shop/territory/lead views; unknown payment status explicitly unverified, no synthetic commissions, payout, private shop POS data or writes. Both `authorized` and `enabled` are OFF by default.
- `web/dealer-portal/dealer-portal.css`: Bengali-first responsive styles, visible keyboard focus.
- `tests/dealer-a06-portal.test.ts`: Node/TSX synthetic API tests (not yet executed).

## A00-owned dependencies — do not silently wire

- Browser routes: `/dealer/login`, `/dealer`, `/dealer/*` require A00 shared `web/main.tsx` routing with verified, active A03 dealer membership and real login context. **Do not render with authorized=true based only on client cookies or URL.**
- A00 must provide opaque non-secret `sessionScope`, rotate on login/logout, revoked role and permission revision; do not pass cookies or token IDs. Keyed inner component drops cached data on scope change.
- Server A03 requires registration and tested dealer migrations, PG18 role/grant/transaction/revocation correctness, 2 dealer / 2 shop adversarial tests and original app CSRF/session middleware. **No backend route currently mounted.**
- If a user holds multiple dealer memberships, current backend responds `DEALER_CONTEXT_REQUIRED`; the frontend does NOT permit arbitrary dealerId selection. A verified member-selection endpoint/design is needed.
- `POST /api/dealer/leads`, attribution transfer, commissions and payouts remain OFF. Their UI is explanatory only and does not post or invent money. Merchant POS invoices, customer phones, cost/revenue and reports must never enter dealer API projections.
- Do not send private fee info to Dealer Portal. Private contract fee is only approved authenticated Admin/legally approved contract access elsewhere.

## QA / release gates

The source introduces no SQL, numbered migrations, `src/app.ts`, `src/auth.ts`, `web/main.tsx`, current merchant signup/login or server financial writers. GitHub metadata/source checks can validate this only in a limited way.

**SKIP until real isolated checkout/dependencies:** `npx tsx --test tests/dealer-a06-portal.test.ts`, `npm run typecheck`, `npm run build`, browser 360px/keyboard/deep reload, actual Fastify A03 401/403/409/503, PG role/session/revocation and original recovery.

**Acceptance:** Master Reviewer source inspect and Node/API/DB/browser test evidence at the exact integrated SHA, then A00-only shared routing and separate release gates. No GitHub Actions, main push, migration apply or production deployment.
