# Agent06 G10 Exchange / G12 Hold — A00 integration handoff (2026-11-14)

**Base A00 SHA:** `c1325657a2c19eda6fd2d2e9543dfd5a701862fb`  
**Task branch:** `task/agent06-g10-g12-post-c132-20261114`  
**Authority:** A00 alone reviews shared canonical writers, assigns/approves migrations, performs final merge/deploy.  
**Safety:** `OZZYL_G10_EXCHANGE_ENABLED` OFF; `OZZYL_G12_HOLD_ENABLED` OFF. Neither 070 nor 079 was registered or applied outside synthetic, disposable PG18. No A00 shared app, Finance, Stock, Auth, migration-manifest, web/main or Android files modified on this branch. No real payment/refund provider called.

## 1. G10 real canonical writer contract — implementation ready for A00 review

New actual writer binding `src/commerce/exchange-canonical-writer-ports.ts` implements the previously synthetic `ExistingExchangeWriterPorts` interface. It reuses **actual** existing `returnPartialTrackedOrder()`, `createOrder()` and canonical `reserveTrackedOrderStock()`/`handoverTrackedOrderStock()`/`releaseUnpaidUndeliveredOrderStock()` in **the same PostgreSQL PoolClient and COMMIT**; it does not create new refund, payment, invoice, stock movement or finance writers. Changes to `src/commerce/exchange-atomic-workflow.ts` add explicit actual collection method to the idempotent request. The `src/commerce/exchange-db.ts` transaction uses a dedicated, restricted login with exactly two non-SETtable inherited roles (`ozzyl_app` and `ozzyl_exchange_writer`), statement/lock/idle timeouts and **unknown COMMIT means readback; do not blindly retry**. `src/commerce/exchange-routes.ts` is **unmounted** and intentionally has no `app.ts` registration.

On each permitted exchange, a single owner-authorized transaction first locks the original invoice (`FOR UPDATE`), checks immutable original line/paid/discount/coupon/tax/quantity and sorted stock-product locks, then invokes the existing canonical partial-return writer to restore physically inspected return stock. That canonical writer records an `EXCHANGE_CREDIT` refund *method* (not actual money out) equal to the original credited amount. Then the existing tracked checkout writer posts the replacement invoice, stock movement, an `EXCHANGE_CREDIT` payment *method* and optional real CASH/MANUAL_MOBILE/MANUAL_BANK extra collected payment. Finally it saves a matching immutable `g10_exchange_allocations` receipt. A00's migrator must ensure the deferred SQL pairing constraints reject any half-posted internal payment/refund at COMMIT.

### Exact money example (poisha)
- Original 2 pieces × 5,000 = 10,000 paid via MANUAL_MOBILE; one inspected piece returned: noncash credit 5,000.
- Replacement one piece = 6,000. Canonical replacement payment records **5,000 `EXCHANGE_CREDIT` + 1,000 MANUAL_MOBILE**. Canonical return refund record stores **5,000 `EXCHANGE_CREDIT`**, NOT an actual 5,000 cash refund.
- Actual recorded receipts across both invoices = **11,000**; actual recorded refund = **0**; paired internal offset = **5,000** each side. The 079 `g10_classified_financial_events` SECURITY INVOKER (PG18) view and `src/commerce/exchange-financial-classification.ts` read-only helper prove this classification. They do not independently change the original invoice/payment, nor create a second ledger.

### Eligible now
- Only **original fully paid tracked physical order**, first exchange on that original invoice, at least one physically handed-over inspected return item; full or partial quantity including fractional unit precision compatible with canonical stock.
- **Replacement total >= original return credit**. Difference is actually collected with user-selected CASH/MANUAL_MOBILE/MANUAL_BANK or remains a due (no invented collection). Return stock is restored only when `returnRestockable=true` with physical inspection. Original sale/handovers/stock movements are immutable; additional return/stock lines and replacement invoice are separate canonical records.
- Discount allocation matches original `returnPartialTrackedOrder` cumulative BigInt floor/telescope; tested one-poisha remainder.
- Original coupon evidence checked when `G11_COUPON_LEDGER_PRESENT=true`; if coupon present, G10 **rejects** pending dedicated coupon reversal integration. Any original tax snapshot or enabled shop tax policy **rejects** pending certified tax rules. No silent untaxed/coupon-adjusted exchange.
- Ordinary immediate-sale invoices, second exchange on the same original invoice, replacement cheaper than returned credit (requires real manual-refund split), payment method mismatch, unverified return, tax/coupon enabled all fail closed. **Do not advertise all retail product exchanges yet.**

## 2. Proposed SQL, governance and blocked financial reporting

`sql/candidates/079_g10_non_cash_exchange_allocation.sql`: **provisional 079**, never inserted into `src/migration-manifest.ts`. A00 to verify whether 079 number remains vacant. Dedicated NOLOGIN role, noncash payment/refund method constraint updates, unique immutable allocation receipt tied to existing canonical return/refund/payment/stock identity, deferred pairing guard and PG18 FORCE RLS, read-only PG18 `security_invoker` event classification view. Generic `ozzyl_app` cannot mint paired internal credit or SET ROLE to the writer. **Do not give `ozzyl_app` writer-group inheritance, and do not create a LOGIN/password in migration SQL.** A00 must certify effective grants/inheritance/role escalation and real auth session provenance.

**CRITICAL REPORT RELEASE BLOCKER:** Existing reporting is not automatically fixed simply because new event methods say `EXCHANGE_CREDIT`. Before allowing any G10 HTTP posting, A00 must modify/verify every canonical report/export that uses financial sums:
- `src/app.ts` owner report/billing export/payment-by-method/refund-by-method and general net flow queries;
- `src/order-delivery-repository.ts` `orderReport`, `exportOrders` and order/return financial DTO semantics;
- `src/report-event-export.ts` `financialEventsForExport`: output dedicated `EXCHANGE_CREDIT_APPLIED` / `EXCHANGE_CREDIT_RELEASED` (or equivalent), not fake `COLLECTION` / `REFUND_RECORDED`;
- `src/report-cashflow.ts` collected vs recorded refunds by methods, with reconciliation;
- `src/customer-routes.ts` billing/customer metrics and event-derived sums;
- `src/retail/analytics-service.ts`, `src/retail/ri06-verified-margin-service.ts`, sales/Cogs/net profit and any derived read model;
- all exported CSV, user dashboard, print receipts and "cash drawer" figures.

Original `invoice.total_minor`, `paid_minor`, `return_credit_minor`, `refund_minor` must **still reflect valid internal adjustments for *receivable balance***; **do not simply delete EXCHANGE_CREDIT methods from due calculations**. Instead exclude them **only from actual money inflow/outflow** and classify as separate noncash internal allocation, **never subtract the offset twice**. The physical refund remains a recorded-only instruction unless independently executed; no PSP settlement inference.

## 3. G12 expiry cleanup, 070 bearer security

G12 Hold/Resume/Discard/UI from the base are reused unchanged. New `src/commerce/held-cart-expiry-route.ts` is **unmounted**: owner-only POST `/api/shops/:shopId/held-carts/retention/purge` with mandatory matched, unexpired original HttpOnly session bearer, transactional membership verification, existing bounded (`maxRows` 1..100, default 50) `purgeExpiredHeldCartsForShop` and count-only audit. No scheduler/periodic background run is introduced. Cleanup retains the FORCE RLS tenancy and Cashier A/B owner-only row rules, no PII in response or audit. This does not create a privileged shop-wide bypass for ordinary cashiers.

`sql/candidates/070_g12_held_carts.sql` already existed in A00 base and is **not edited, registered or approved here**. Production activation depends on 061–064 session issuer/ACL certification (security issue #23), A00 tenant+cashier RLS owner approval, provisioned database credentials, actual primary API/auth QA and a bounded job/manual operator policy. If a real production authentication cookie is revoked, the proof must fail immediately. Owner-only purge API is reviewed/proposed, not live.

## 4. Disposable local QA evidence — no production mutation

### Real G10 canonical financial + stock
```bash
node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only 1f763487da20ff4d62e62eaa40c87232dc0c0f35
```
**17/17 real PostgreSQL 18 financial/security checks PASS**, canonical schema baseline 60 migrations + **candidate 079 applied only inside disposable Docker PG18**, restricted app vs exchange executor login, true `returnPartialTrackedOrder`/stock/`createOrder` writes. Actual partial/full exchange, 1-poisha original discount, paired noncash read model, same-key replay, concurrent *different-key* race (one commit, one denied), changed request, wrong tenant, insufficient stock, test-trigger refund failure, test-trigger replacement invoice failure **after return stock restore** (entire transaction rollback), tax-on denial, cashier revoked/owner revoked/receipt blocked. Transaction inserts are not mocked. Correct synthetic physical collection/read model: 11,000 vs noncash 5,000. No provider settlements. Docker automatically removed.

### G12 real RLS/expiry QA
```bash
node --import tsx scripts/agent06-g12-070-retention-pg18.mjs --isolated-only 1f763487da20ff4d62e62eaa40c87232dc0c0f35
```
**16/16 G12 PG18 checks PASS**, plus two independent legacy **synthetic G10 orchestration** checks. A/B in same shop, owner sees both, forged actor-GUC no read, wrong bearer HTTP role spoof blocked, stale session, concurrent CAS, expiry, exact stock/price review, bounded SKIP LOCKED purge, two workers and wrong-tenant independence, new owner-only purge route and audit. No invoices/payments/refunds/stock written in G12 QA. Test Fastify fixture auth is synthetic (not real production authenticated login).

### Browser and local typecheck
- `node scripts/agent06-g12-two-device-browser.mjs`: **1/1 PASS**, three Chromium pages (two device tabs with same Cashier A, one Cashier B), 390×844 viewport, CAS, private list/detail, expiry, price/stock restore-review, ZERO checkout posts. Mocked HTTP server; not full production Android or signed-in browser UAT.
- `node --import tsx --test tests/agent06-exchange-financial-classification.test.ts`: **4/4 PASS**, exact noncash vs physical flow and mismatch/overflow.
- `npm run typecheck`: **PASS** on **older local QA checkout** with candidate source files temporarily overlaid and A00 preflight dependencies. NOT exact combined A00 SHA; local test HEAD remains `1f763487...`. Untracked temporary test files were isolated; A00 shared original files restored where overlaid.

**Do not misrepresent any of these as a full candidate SHA checkout, live auth test, live/provider test, or production readiness.** Exact combined-source SHA typecheck/build, real new login/PG18 grants + auth session proof, view/report parity, API/browser integrated and Android smoke, R2 backups + restore, migration/rollback policy and A00 integration gates are still mandatory.

## 5. A00 decisions and sequence

1. Approve/rename (if needed) **079** and confirm independent PG login roles; secure noncash row restrictions; decide whether **070** can activate after Auth #23 closure. Do not re-register historical migrations.
2. Integrate all reporting/CSV/customer/analytics queries to physically exclude `EXCHANGE_CREDIT`, while balance/credit math continues to include it; prove end-to-end accuracy and coupon/loyalty/tax policy. This is **P0 blocker** to activating G10.
3. Review whether the first supported G10 version may ship **tracked-only + first-ever return + equal/more expensive replacement**. Cheaper exchanges and ordinary retail partial-return need a reviewed canonical split event contract, not duplicate refund/cash writers. Original coupons and tax are blocked pending their separate policy.
4. Only after verified consent, G10 API registration and G12 bounded purge route registration in A00's shared `app.ts`; both flags default OFF. Request body cannot enable either.
5. Cold-start/effective PostgreSQL grants (including role SET/INHERIT), concurrent device E2E and lost-response readback. Test actual offline/transport COMMIT uncertainty without blind retry; test real Android/Browser with signed-in sessions. Snapshot R2 backup/restore and production operations approval before any activation.

**No main merge, live SQL registration/deployment, provider call, production writes or automatic hold purge occurred from this task branch.**
