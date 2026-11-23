# Ozzyl Billing — Full Project Completion & Release Tracker

**Review date:** 2026-11-23 · **Repository:** rahmatullahboss/ozzyl-billing-saas

## Source truth / release boundaries

- Reviewed remote main before this tracker update: 98e4d93eff10a1c10f1e5f7c2d0846b79b08e89a. Main is the V1 source baseline; no fresh proof of its exact production deployment was obtained.
- Integrated advanced source (GitHub verified): integration/a00-final-complete-20261122 at 408adfbe94cad445676a8769aaf81d8e71b1bec0. QA-only manifest contains 107 ordered UNNUMBERED SQL proposals; original 87 registered migration source entries remain unchanged. 107/107 disposable PG18 and 194-entry populated rehearsal passed, which is NOT production migration admission. See A00-FINAL-107-MULTIAGENT-INTEGRATION-20261123.md on the integration branch.
- Numerous older unmerged branches/worktrees exist. Count of branches is not a count of deployable work. Never force-push, delete others' dirty work or merge historical changes without unique-patch review.
- **V1 core first:** single-shop checkout, customer, credit/collection, expenses, barcode/label/receipt. **Advanced conditional:** G16/multi-branch, physical MUS/serial packs, regulated pharmacy, ACTIVE G10 exchange, finance correction posting, provider accounts.
- Main merge, production Docker deployment, production SQL admission and new Android APK are distinct events. Risk-based local QA only for changed functionality, and live change only after verified automatic existing DB+private-media R2 backup plus recovery evidence. No redundant manual development backups.

Status codes: BASELINE_MAIN = source present in main, not live certification; MAIN_MERGED = reviewed source/test merged to main, not live deployment; QA_ONLY = source tested in isolated integration but NOT registered/released; IN_PROGRESS = implementation has remaining functional/QA work; OPEN = posting/critical functionality missing; EXTERNAL_HOLD = real provider, operator, legal or hardware evidence required. Do not use DONE_LIVE without actual deployed SHA and authenticated smoke.

## V1 functional inventory and next actions

| ID | Module | Current status | What remains for usable production |
|---|---|---|---|
| V1-01 | Signup/identity, shop subscription, owner/cashier RBAC | BASELINE_MAIN | Verify latest live login/session revocation, cross-tenant 403 and entitlement |
| V1-02 | Compact POS invoice, discount, customer, price/receipt | BASELINE_MAIN | Merchant UI on 320/390/1024, actual checkout/reprint without regression |
| V1-03 | Customer credit/advance, later collection, partial delivery | BASELINE_MAIN | Combined original due+handover+return+refund atomic real-PG checks |
| V1-04 | Product, optional stock, barcode/labels, purchases/AP | BASELINE_MAIN | Full supplier balance/return and scanner/print merchant smoke |
| V1-05 | Expense/payment/void and original refund | BASELINE_MAIN | Correct event dates, source financial report and role/rollback verification |
| V1-06 | Expense read-only Today/Week/Month/Year | MAIN_MERGED | Source 98e4d93e verified: 12/12 calendar + Chrome 2/2 + typecheck/build; LIVE deployment not verified; this is not audited P&L |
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
| ADV-05 | Pharmacy GRN/FEFO/hold/quarantine/disposal/relocated supplier return + owner bulk hold + recall trace | QA_ONLY / IN_PROGRESS | A00 107 source 19/19 native, owner bulk selected hold, recall private original contact trace and 194-entry rehearsal PASS; independently licensed operator/device and production migration still missing | P0 / EXTERNAL_HOLD |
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

1. **REL-01 — Migration governance HOLD.** Read actual installed migration SHA/versions across applicable installations (without making live writes), resolve historical 087+ collisions by additive bridges, reserve unique forward-only numbers. All 107 SQL candidates are QA_ONLY/NOT_ADMITTED.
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

## 2026-11-23 authoritative running-work tracker (reconcile every subsequent run)

This is the **one owner-facing master workflow status file**. Source ancestry records are in OZZYL-BRANCH-REF-INVENTORY-20261123.json; machine ancestry is not proof of functional completeness. Never silently change IN_PROGRESS to DONE merely because an Agent writes a handoff.

| Work ID | Owner | Done (verified source/evidence) | Doing / actual current state | Remaining acceptance / block | Commit anchor |
|---|---|---|---|---|---|
| V1-06 | A00 / Report | Date presets in main, 12/12 pure and 2/2 targeted Chrome/mobile, Web/API build | MAIN_MERGED, live deployment not checked | Only live app version/smoke if deploying this source | main 98e4d93e |
| A00-107 | A00 Integration | All latest A/B/C/E and D106 reviewed branch tips merged; 107/107 PG18 schema and 194 replay; 70 restricted functions and 45 trigger checks | QA_ONLY source, GitHub pushed; no prod database migration | Independent signed finance/RLS/stock acceptance and 107 forward numbered migration plan | integration 408adfbe |
| PACK-COGS | Agent A | One-transaction original physical pack movement/COGS witness, 3/3 native with proper scoped mode, rollback proof | QA_ONLY integrated | Internal G10 exchange credit/cash and source final transaction settlement, no synthetic bank equivalence | Agent A a49dad1f |
| WARRANTY-PREFLIGHT | Agent B | Owner-only GET original-sale/serial/approved-claim preflight and browser approval, original exact custody 18/18 | QA_ONLY advisory, postingAllowed false | Actual ACTIVE replacement writer, cash/due/serial and warranty claim posting, 403/replay/combined tests | Agent B 613de4ad |
| PHARMACY-BULK-HOLD | Agent C | Owner-selected 1–25 original lots atomically held, exact retry, 19/19 native and focused Chromium | QA_ONLY original protected lot writer | Integrated reserve/handover/customer return, generic expiry/review and actual regulated operator sign-off | Agent C 1bc5e787 |
| PHARMACY-RECALL | Agent E | Original batch affected-invoice owner-only lookup, contact phone visibility, paginated 50+1 browser, no auto-notification | QA_ONLY; proposed event index at candidate #107 | True customer recall contact log/message receipt requires independent consent/provider; medication customer return unresolved | Agent E bdb1a5c9 |
| G16-ORIGIN | Agent D | Source-only reverse origin custody after destination revocation; 11/11 PG and Chromium 1/1 | QA_ONLY #106, original branch lock and session | Independently certified all-installation cutover and mixed pack/serial/batch remote fulfillment | Agent D 4c503383 |
| PHARMACY-POSTING | Agent E + G16 | FEFO, supplier receipt/return, quarantine location/cost completed in isolated tests | IN_PROGRESS / QA_ONLY | Original shop/branch lot reservation → handover → post-expiry and customer/partial return; no competing table, all writes one original ledger | A00 408adfbe |
| G10-ACTIVE | Agent B + C + D | Quote, advisory serial/warranty and physical pack cost proof | OPEN / P0 | Atomic source invoice return + new issue + exact credit or bank refund authority + serial transfer + report reconciliation; original writer only | A00 408adfbe |
| PAYMENT-CORRECTION | Agent C | Review and withdrawal UI/negative path available | OPEN / P0 | Actual immutable payment correction compensating event and exact drawer/supplier/customer/source posting; forbid history mutation | A00 408adfbe |
| MIG-P0 | Dedicated migration owner + A00 | Synthetic 194 QA entries and 87 source ledger preservation, rollback/drift PASS | BLOCKED: all installed DB histories and forward numbers not certified | Read-only installed actual migration history + collision-free additive forward admission + independent approval | A00 408adfbe |
| QA-FINAL | Agent F | Earlier scoped independent 105 source/candidate suites PASS; one populated rehearsal failed infrastructure startup | IN_PROGRESS; no independent 107 final-SHA sign-off | Full authenticated multi-domain PG/Browser/Android, final security/finance/recovery and real hardware | F f5096182 |
| HARDWARE-RELEASE | Android owner + Merchant | Web + Android shared source and earlier emulator evidence | EXTERNAL_HOLD | Real Bluetooth SPP auto-cut, native camera/scan, signed APK and customer receipt merchant acceptance | pending |

## Branch review rules / why not all branches can go directly to main

A00 combined advanced source changes over a thousand paths, including original billing, stock, financial and auth consumers, and **107 NOT_ADMITTED SQL proposals**. Merging all by ancestry without final migration/settlement/tenant verification would create unavailable table/function calls and false-positive buttons in production. The reviewed completed V1 date filter is in main. A/B/C/D/E new partial software is **merged into advanced A00 integration and pushed**, not released. Older D 89/93/97/101 and prior A source branches are historical/divergent and must be compared with latest successors rather than blindly merged; older Android Google auth/history is held pending actual Android security/upgrade and API denial tests. Full SHA/ancestor census lives in OZZYL-BRANCH-REVIEW-20261123-BN.md.

## Distinct large Agent assignments (implementation, not another planning-only cycle)

- **Agent E — Pharmacy P0:** canonical source lot identity -> reserve/FEFO/partial handover/expiry/partial return/reversal, exact current branch/location, one original inventory/COGS writer; real tenant+wrong-location+concurrency PG test and authenticated browser. Implement and hand off a runnable patch.
- **Agent C — Finance P0:** real original payment correction posting plus G10 exchange credit and downgrade cash through original restricted payout/settlement authority. Reconcile 100% exact integer money, drawers, customer/supplier dues and historical reports; no second cash ledger.
- **Agent B — Serial/Electronics P0:** ACTIVE warranty replacement/physical handback/exchange with old+new serial and original quote/claim, approved coverage, partial returns/IMEI, MSI/EMI adjustment and owner/cashier denial. Partner C and D; not a second independent exchange invoice engine.
- **Agents A and D — Pack + G16 P0:** owner-approved real opening source, whole/partial physical transfer, quarantine/loss/return, pack/serial conservation, crossbranch sale/fulfillment/receipt, and original cost proof; no duplicate stock and immutable movement receipts.
- **Agent F — independent security/release:** run full final exact SHA source/API/PG18+RLS/Chrome/Android with actual authenticated users and negative money/stock tests; classify SKIP and BLOCK with evidence; do not self-certify or rewrite acceptance to PASS.
- **Migration owner / A00:** inspect every actual installed ledger **read-only**, resolve version collision, admit forward-only SQL if fully reviewed, stage source, then independently safe main merge / Docker deployment. Keep all advanced feature flags OFF until relevant acceptance passes.

Next update must record exact work ID, branch/head, status, test command+result, unresolved blockers and final merge/deploy SHA. No false completion on an unapproved software simulation.
