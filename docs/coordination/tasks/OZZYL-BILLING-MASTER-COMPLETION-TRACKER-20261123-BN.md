# Ozzyl Billing — Full Project Completion & Release Tracker

**Review date:** 2026-11-23 · **Repository:** rahmatullahboss/ozzyl-billing-saas

## Source truth / release boundaries

- Reviewed remote main: bf792fff7ca4bcc079bc652b1770ef7f2d347340 (2026-11-19). Main is the V1 source baseline, NOT a fresh verification of what is deployed today.
- Integrated advanced source: integration/a00-final-complete-20261122 at 622999a23d943885172bff1ccf36d17c2ffe4fce: 882 commits ahead of reviewed main. QA-only manifest contains 105 ordered UNNUMBERED SQL candidates; original 87 registered migration source entries remain unchanged. 105/105 disposable PG18 and 192-entry populated rehearsal passed, which is NOT production migration admission.
- Numerous older unmerged branches/worktrees exist. Count of branches is not a count of deployable work. Never force-push, delete others' dirty work or merge historical changes without unique-patch review.
- **V1 core first:** single-shop checkout, customer, credit/collection, expenses, barcode/label/receipt. **Advanced conditional:** G16/multi-branch, physical MUS/serial packs, regulated pharmacy, ACTIVE G10 exchange, finance correction posting, provider accounts.
- Main merge, production Docker deployment, production SQL admission and new Android APK are distinct events. Risk-based local QA only for changed functionality, and live change only after verified automatic existing DB+private-media R2 backup plus recovery evidence. No redundant manual development backups.

Status codes: BASELINE_MAIN = existing main source, not fresh live certification; QA_ONLY = source and synthetic tests in isolated integration, not admitted; OPEN = business workflow missing; EXTERNAL_HOLD = real provider, operator or hardware evidence required; SAFE_MAIN_SLICE = no-finance independent main-based change ready after exact tests. Do not label anything DONE_LIVE without actual deployed SHA and smoke.

## V1 functional inventory and next actions

| ID | Module | Current status | What remains for usable production |
|---|---|---|---|
| V1-01 | Signup/identity, shop subscription, owner/cashier RBAC | BASELINE_MAIN | Verify latest live login/session revocation, cross-tenant 403 and entitlement |
| V1-02 | Compact POS invoice, discount, customer, price/receipt | BASELINE_MAIN | Merchant UI on 320/390/1024, actual checkout/reprint without regression |
| V1-03 | Customer credit/advance, later collection, partial delivery | BASELINE_MAIN | Combined original due+handover+return+refund atomic real-PG checks |
| V1-04 | Product, optional stock, barcode/labels, purchases/AP | BASELINE_MAIN | Full supplier balance/return and scanner/print merchant smoke |
| V1-05 | Expense/payment/void and original refund | BASELINE_MAIN | Correct event dates, source financial report and role/rollback verification |
| V1-06 | Expense read-only Today/Week/Month/Year | SAFE_MAIN_SLICE | Dhaka calendar, existing original report API and mobile filter; not audited P&L |
| V1-07 | POS58/POS80, A4/A5, digital invoice, original receipt | BASELINE_MAIN | Real Bluetooth/USB cut, customer info and English/Bangla hardware checks |
| V1-08 | Sales, expense, cost reports and CSV | PARTIAL | Audited net profit and full-period source-verified cost cannot be inferred from gross margin |
| V1-09 | Shared Web + Capacitor Android app/scan/print | PARTIAL | Latest APK, real phone scanner/BT printer, signed distributable acceptance |
| V1-10 | Private WebP images/backup and recovery | PARTIAL | Latest automatic DB+media receipt and independent recovery validation at live deployment |

**Expense date preset safe-slice test evidence:** 12/12 exact Dhaka pure tests, 2/2 targeted Chrome including desktop/390/320 and actual filtered API requests, TypeScript PASS and Web/API build PASS on main-based task branch. Existing isolated fixture missed LanguageProvider: fixed test harness only. This is date filtering; it is NOT new net profit math.

## Advanced financial / physical work still not complete

| ID | Concrete workflow | State | Required implementation & acceptance | Priority |
|---|---|---|---|---|
| ADV-01 | G16 multi-branch, warehouse, physical stock and opening cutover | QA_ONLY | Installation-aware historical opening + original GRN/sale/return conservation and forced tenant/branch RLS | P0 |
| ADV-02 | Multi-unit Piece/Box/Carton, pack open/repack/bundle, scale | QA_ONLY | One immutable unit-specific invoice, pack/serial physical stock and exact return/repack accounting, hardware scan | P0 |
| ADV-03 | Pharmacy lot reservation → handover → expiry | OPEN | Use only existing canonical G16 lot/location/stock writer; reject competing location projections, reserve once, FEFO, actual handover | P0 |
| ADV-04 | Pharmacy original customer partial return and inspected release | OPEN | Original sold batch quantity, cash credit and COGS reversal with authority; no automatic saleable release of quarantined medicine | P0 |
| ADV-05 | Pharmacy GRN/FEFO/hold/quarantine/disposal/relocated supplier return | QA_ONLY | 105 candidate source tested; real licensed operator/merchant evidence and production migration gate still missing | P0 / EXTERNAL_HOLD |
| ADV-06 | ACTIVE exchange and warranty upgrade/downgrade settlement | OPEN | One canonical original invoice+unit+serial, both physical legs, bounded actual cash refund/credit and noninflated reports | P0 |
| ADV-07 | Actual payment correction posting (not review only) | OPEN | Immutable source-tied compensating payment, drawer/due/refund/report accounting, replay and independent finance verification | P0 |
| ADV-08 | Electronics serial/IMEI, warranty repair/exchange, EMI | PARTIAL/QA_ONLY | End-to-end source GRN → exact serial sale/return/repair/EMI payment and customer statement | P0 |
| ADV-09 | Full audited net P&L and lifetime customer/supplier reconciliation | PARTIAL | Reconcile revenue, returns, original WAC/COGS, expenses and unknown cost without fabricating zero | P0/P1 |
| ADV-10 | Coupons/campaigns/loyalty, persistent carts, manual provider reconciliation | PARTIAL | Actual canonical checkout + consent/STOP + signed provider settlement separate approval | P1 |
| ADV-11 | Public storefront, courier, customer invoice link, merchant domain | PARTIAL | Actual provider pickup/return/settlement, DNS/TLS and tenant host proof | P1 |
| ADV-12 | G15 offline nonfinancial drafts | PARTIAL | Offline financial sale NOT authorized without device journal, revocation and server revalidation | P2 |
| ADV-13 | SMS/reminders, subscription autocharge and real payment gateway | EXTERNAL_HOLD | Genuine provider credentials, cost/consent, signed callback and real reconciliation | P2 |
| ADV-14 | 6–7 core UI languages and true POS multicurrency | OPEN | Exact FX ledger/refund and receipt glyph coverage; BN/EN and BDT core remain | P2 |

## Release blockers and required execution order

1. **REL-01 — Migration governance HOLD.** Read actual installed migration SHA/versions across applicable installations (without making live writes), resolve historical 087+ collisions by additive bridges, reserve unique forward-only numbers. All 105 SQL candidates are QA_ONLY/NOT_ADMITTED.
2. **REL-02 — Independent approvals HOLD.** Exact final-SHA review for auth/RLS, supplier/financial integrity, serial/stock physical conservation, Android/security. Self-reported PASS from the same author does not equal an independent release approval.
3. **REL-03 — Real end-to-end HOLD.** Full latest combined authenticated Fastify PG18 checkout, original per-batch sale/return, exchange/EMI/payment correction under branch and concurrency, no double ledgers. Scoped synthetic tests are not a complete acceptance.
4. **REL-04 — Device/operator/provider HOLD.** Bluetooth SPP auto-cut, real Android camera/barcode, signed upgrade, merchant pharmacy/legal classification, external payments/SMS and domain activation each require their own evidence.
5. **REL-05 — Production release HOLD for advanced.** Before live migration inspect existing automated DB+media backup and signed recovery evidence; do not create fake receipts or run repetitive manual backups. After valid independent gates, stage, merge non-force, deploy and smoke each feature in safe order. Keep advanced flags OFF until certified.

**Ownership and next work:**
- A00: Merge tested standalone V1 code before advancing V2, reconcile main/current integration, maintain this tracker and publish exact SHAs, no automatic deployment.
- Agent E (Pharmacy): canonical reserve/handover/expiry/customer return, no second stock table; actual original claim and FEFO.
- Agent C (Finance): true original payment correction and G10 settlement via restricted money writer; no invented bank cash.
- Agents A/D (Stock/G16): opening, branch physical conservation and all active pack/serial custody paths.
- Agent B (Electronics): ACTIVE exchange/warranty/EMI/serial reconciliation on original invoice.
- Agent F (independent QA): same-final-SHA negative PG, browser+Android+device/regulatory and installation acceptance; document FAIL/SKIP, do not copy author assertions.
- Migration owner: historical installed ledger read-only, forward-only SQL admission and real production preflight only after approvals.

Update each status only with: source SHA, exact positive/negative result, database role/manifest, owner, deployment SHA, real device/provider evidence where applicable. **A code commit or mock browser test does not certify production.**
