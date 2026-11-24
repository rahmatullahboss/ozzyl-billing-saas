# Ozzyl Billing — POS commercial release checklist
**24 Nov 2026 · Initial status HOLD, not independently certified.** Ordinary connected single-outlet retail, BDT, BN/EN. PASS all P0 or justified NOT_APPLICABLE only for excluded features. Source presence != QA != live.

| ID | Must-have | Source lead | Acceptance required |
|---|---|---|---|
| P01 | Signup/login/reset, owner/cashier, trial/manual renewal | auth, identity, V1-01 | actual login, revocation, expiry, cross-tenant deny, no unauthorized reports |
| P02 | Product/category/SKU/barcode, cost/price, optional stock, opening/import | catalog, stock, V1-04 | exact opening, duplicate SKU, stock adjustment, low-stock and count |
| P03 | Fast checkout, quantity/discount, authorized walk-in, named credit customer, split cash/manual bank/mobile and change | app.ts, money, V1-02 | server exact poisha, atomic invoice/stock/payment, retry/unknown commit original receipt, no double-post |
| P04 | Supplier, purchase/GRN, cost, partial payment/due, supplier return | retail/purchase-routes, 030–039 lineage | original GRN/payment/return, WAC/COGS/stock conservation, AP balance, owner permission |
| P05 | Customer due/advance, collection, return/refund/void | order-delivery, retail/refund, 022–027 | original invoice paid/due and stock/COGS reversal, full/partial where exposed, event-date report, real cash settlement or lawful credit |
| P06 | Cash shift/drawer, expense/payment and day close | cash-shift, expense, V1-05 | opening + collections − payouts, counted variance and actor/date, correct cash vs recorded bank/mobile, ordinary payment correction or explicit audited reversal/rebill |
| P07 | Owner daily sales/returns, due, purchase, stock, expense, payment totals, gross margin if cost known, CSV | reports, V1-06/08, Agent3 | Dhaka dates, original ledger parity, unknown cost visible; no audited net P&L claim |
| P08 | POS58/80 and A4/A5 as offered, barcode labels, responsive BN/EN UI | print, V1-07/09 | supported physical scanner/USB thermal, readable Bangla, reprint no double sale, 320/390/1024 widths; BT/Android only if real-device certified |
| P09 | Reliability, migration and recovery | db.ts, migration manifest, ops | POS dependency closure, installed ledger/hash, fresh/upgrade/replay/rollback PG18, verified existing automatic DB+media recovery |
| P10 | Scope isolation + negative QA | RLS, auth, entitlement/flags | unapproved modules hidden AND server-denied, no missing schema runtime; tenant/role and conservation, existing active features preserved |
| P11 | Merchant onboarding/support | onboarding, import/export | pilot opening balances, guides, price, limitations, support channel and real day-close signoff |
| P12 | Performance baseline | Fastify/PG | representative concurrent checkout/reports, p50/p95, error, lock/pool/CPU; proposed checkout p95 ≤500ms, search ≤150ms, dashboard ≤1s (targets not measured) |

## Not blockers for ordinary retail
Multi-branch/G16/warehouse; advanced pack/repack/bundle/scale; electronics serial/warranty/EMI; pharmacy FEFO/reservation; storefront/courier/domain; loyalty/marketing/SMS; auto PSP; offline financial sale; multicurrency; additional languages; full GL/HR/CRM/manufacturing. Basic unit selling and partial delivery only if certified, otherwise do not expose to new merchants. Any relevant shared dependency needed for P01–P12 remains mandatory P0; prior live entitlements must not be broken. Android signed APK/camera/BT cut mandatory for advertised Android SKU, not verified web+USB pilot.

## Execution
1. A00 refresh refs, census actual changed paths, installed ledger/live feature inventory read-only; map P01–P12 to exact source/tests/migrations; choose minimal dependency closure, reuse qualified prior patches; never bulk-admit SQL.
2. POS owner P02/P03/P08; stock owner P04/P05 stock; Finance P05/P06/P07; security/migration P01/P09/P10; merchant and independent QA P11/P12. Advanced agents continue separate work; shared fixes coordinated by A00.
3. Risk-based changed-feature QA, then exact combined SHA authenticated PostgreSQL18/Fastify/browser, negative tenant/role, retry/concurrent/rollback/conservation; applicable physical scanner/printer tests. No GitHub Actions, no fake PASS.
4. Record scope/excluded flags, exact commit, test commands/counts/FAIL/SKIP, installed migration hashes and authorized forward plan, supported device models, automatic backup/recovery proof, merchant evidence, owner/independent review, rollback, deployment and authenticated smoke. Existing daily automatic backup only; no unnecessary development restore.
5. GO only after in-scope gates pass, no unknown stock/money/security issue; demos and leads can start now, paid production pilots after GO. Start small and monitor.

| Current gate | Status |
|---|---|
| POS source/dependency closure | OPEN |
| Exact final SHA / migration | HOLD |
| Hardware/merchant | HOLD |
| Commercial production | HOLD |
