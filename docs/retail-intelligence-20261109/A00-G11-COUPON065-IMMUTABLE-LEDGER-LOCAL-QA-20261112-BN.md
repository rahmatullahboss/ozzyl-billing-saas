# A00 — G11-M1 Coupon 065 secure PostgreSQL foundation (2026-11-12)

**Scope:** source-only integration, A00, `task/g11-m1-coupon065-pg-ledger-20261112`. No coupon is activated on a merchant's bill. The existing single Fastify/PostgreSQL/React/Capacitor application stays authoritative.

## Concrete implementation

1. `sql/065_g11_coupon_financial_ledger.sql` is a **CANDIDATE FILE ONLY** and is **NOT added to `src/migration-manifest.ts`**. Production migration ledger remains at 60. It creates:
   - `g11_coupon_offers`: shop/code-unique exact-poisha rule, active OWNER approval evidence and one-way DRAFT → ACTIVE → CLOSED (no reactivation).
   - `g11_coupon_redemptions`: same-shop coupon/customer/invoice FKs, immutable original coupon receipt, idempotency uniqueness and per-offer serialization.
   - `g11_coupon_reversals`: immutable evidence referencing canonical void, full refund or partial-return events. Partial coupon credit is enforced via exact cumulative financial proportions inside PostgreSQL: floor(original coupon discount × cumulative returned invoice net / original invoice net) less previously credited coupon amounts.
   - Three FORCE-RLS relations, explicit shop scoping and a **NOLOGIN `ozzyl_coupon_writer` group**. Generic `ozzyl_app` cannot INSERT or modify coupon evidence. No real login or secret is created.
2. `src/g11-coupon-pg-repository.ts`: actual transaction-bound Owner draft, explicit one-time activation and closure, locked offer and exact quote, transaction-matching receipt, canonical refund/return compensation. Reuses `shared/g11-coupon-quote.ts` and `src/g11-coupon-checkout-contract.ts`. It does **not** add an invoice system.
3. `src/g11-coupon-checkout-db.ts`: optional `G11_COUPON_CHECKOUT_DATABASE_URL`; a dedicated login must inherit `ozzyl_app` and `ozzyl_coupon_writer` on the **same DB**. Rejects owner/general/auth/dealer/refund credential reuse, wrong role, superuser and BYPASSRLS. One exact connection and PG transaction is used for existing invoice + coupon; missing credential produces 503. **No HTTP handler calls this pool yet.**
4. `scripts/g11-coupon065-disposable-pg18.mjs`: only runs with exact branch SHA and explicit `G11_COUPON065_LOCAL_ONLY=YES`, never production. Fresh localhost-only PG18 Docker, current 60 migration apply/replay, independently applies 065 in disposable DB, exercises actual SQL and repository, and removes container.

## QA evidence

- Code-tested SHA **`cc7df00d9eaea8f12180b9e701ab26171ecf28fa`**: `G11_COUPON065_PG18_PASS`.
- Current 60 migrations apply and replay PASS; candidate 065 applied only in isolated QA DB, three FORCE-RLS tables.
- Ordinary SQL-role direct coupon forgery DENIED; shop-crossing read denied; direct immutable update denied.
- Two simultaneous claims on a one-use coupon: exactly one success, one limit refusal.
- Verified full refund restores a use; forged refund reference is denied. Partial return with 3,000/6,000 net credits on a 9,000-net invoice and 1,000 coupon: exactly **333 + 667 poisha** discount credits; a forged 500 credit is denied.
- PostgreSQL microsecond timestamp bug found and fixed by comparing the canonical event in SQL, not a truncated JS Date.
- Inactive draft requires explicit Owner activation, closure cannot be reopened.
- Dedicated coupon-capable DB connection: deliberate failure **after invoice and coupon receipt INSERT** rolls both back; successful retry commits both in one PG transaction.
- Independent synthetic PostgreSQL dump/restore: **5 offers, 6 redemptions, 3 reversals, 3 FORCE RLS tables** identical after restore, with 60 canonical migration history entries.
- Full existing QA on the code-tested feature baseline: 602 total, **566 PASS / 0 FAIL / 36 SKIP**, 32/32 focused Coupon tests, 5/5 Chromium M2 preview, 18/18 ops; TypeScript and production build PASS. This evidence must be rerun at final combined main SHA if main changes.

## Remaining release blockers — no false live claims

- **65 is not registered/applied**, and `G11_COUPON_CHECKOUT_DATABASE_URL` has not been provisioned on the production host.
- The ordinary `POST /api/shops/:shopId/bills` and tracked-order checkout **do not yet dispatch a coupon request**; the new repository/DB wrapper is **not wired to the live payment/stock/idempotency transaction**.
- Ordinary refund, owner void, tracked full and partial returns must call compensation **in their existing financial transactions**, with a secured coupon-capable credential, or fail closed. Do not ship redeemable offers before every relevant reversal flow is integrated.
- Owner offer CRUD UI/API, cashier coupon input, quote preview, tax interaction, receipt/audit presentation, invoice read-back and browser financial E2E remain unimplemented.
- Physical payment-provider settlement, WhatsApp/SMS sending, verified customer STOP and actual Google GIS human login remain separate G11/QA gates.

**Safe merge contract:** The five added files (candidate SQL, repository, isolated pool, QA script, this checkpoint) may be merged as inactive source only. Do not add 065 to manifest, create production coupon login, deploy a functional coupon claim endpoint, or report customer coupon availability based on synthetic QA alone. Ordinary billing, credit delivery, cash refund, stock and authenticated Consent remain unaffected.
