# Ozzyl Billing — Full Project Completion & Release Tracker

**Review date:** 2026-11-23 · **Repository:** rahmatullahboss/ozzyl-billing-saas

## Source truth / release boundaries

- Reviewed remote main at the start of the five-agent merge: 730f40052bd28aa1c6611d877d3eabe00422b5b5. Main is the V1 source baseline; exact live production SHA has not been certified. A00 source of five-Agent merged implementation is recorded in A00-AGENTS1-5-COMBINED109-INTEGRATION-20261123-BN.md.
- Integrated advanced source: the previous 107-candidate checkpoint was expanded by merge of Agents 1–5 and QA-only candidates #108–109; exact prior A00 source merge before tracker update was 342e6fcb5548f59e37518c379ebee1ed8617a6f2. 109/109 disposable PostgreSQL 18, 196-entry populated migration rehearsal, 73 restricted functions and 49 private trigger checks PASS; original 87 registered migration source entries remain unchanged. No production SQL admission. See A00-AGENTS1-5-COMBINED109-INTEGRATION-20261123-BN.md.
- Numerous older unmerged branches/worktrees exist. Count of branches is not a count of deployable work. Never force-push, delete others' dirty work or merge historical changes without unique-patch review.
- **Mandatory owner V1 release rule (2026-11-23):** complete **all already-started ongoing functionality** in stock/G16/MUS, electronics/warranty/EMI, canonical finance/exchange, pharmacy and other implemented V1 modules **before** releasing Version 1. No silent V2 deferral of an unfinished in-progress workflow. Untested real provider/hardware/merchant/regulatory steps remain explicit release holds; no invented acceptance.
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
| ADV-05 | Pharmacy original GRN/FEFO/hold/quarantine/supplier return + bulk hold + private recall contact audit | QA_ONLY / IN_PROGRESS | A00 109: 19/19 native original pharmacy, manual recalled-lot contact owner POST and pagination PASS; no physical call, reservation/handover/return and licensed operator/device acceptance still missing | P0 / EXTERNAL_HOLD |
| ADV-06 | ACTIVE exchange and warranty upgrade/downgrade settlement | OPEN | One canonical original invoice+unit+serial, both physical legs, bounded actual cash refund/credit and noninflated reports | P0 |
| ADV-07 | Actual payment correction and method correction | PARTIAL / QA_ONLY | Manual BANK/MOBILE recorded noncash amount correction now posts one immutable negative original-payment compensation; native rollback/replay/next-day report PASS. CASH, wrong method replacement, physical refund/drawer and independent finance acceptance remain OPEN | P0 |
| ADV-08 | Electronics serial/IMEI, warranty repair/exchange, EMI | PARTIAL / QA_ONLY | EMI return/refund/owner cancellation and fresh statement implemented; Chromium 5/5 PASS. Actual ACTIVE warranty replacement, cross-invoice exchange EMI adjustment and device acceptance remain OPEN | P0 |
| ADV-09 | Full audited net P&L and lifetime customer/supplier reconciliation | PARTIAL | Reconcile revenue, returns, original WAC/COGS, expenses and unknown cost without fabricating zero | P0/P1 |
| ADV-10 | Coupons/campaigns/loyalty, persistent carts, manual provider reconciliation | PARTIAL | Actual canonical checkout + consent/STOP + signed provider settlement separate approval | P1 |
| ADV-11 | Public storefront, courier, customer invoice link, merchant domain | PARTIAL | Actual provider pickup/return/settlement, DNS/TLS and tenant host proof | P1 |
| ADV-12 | G15 offline nonfinancial drafts | PARTIAL | Offline financial sale NOT authorized without device journal, revocation and server revalidation | P2 |
| ADV-13 | SMS/reminders, subscription autocharge and real payment gateway | EXTERNAL_HOLD | Genuine provider credentials, cost/consent, signed callback and real reconciliation | P2 |
| ADV-14 | 6–7 core UI languages and true POS multicurrency | OPEN | Exact FX ledger/refund and receipt glyph coverage; BN/EN and BDT core remain | P2 |

## Release blockers and required execution order

1. **REL-01 — Migration governance HOLD.** Read actual installed migration SHA/versions across applicable installations (without making live writes), resolve historical 087+ collisions by additive bridges, reserve unique forward-only numbers. All 109 SQL candidates are QA_ONLY/NOT_ADMITTED; original 87 registered migrations untouched.
2. **REL-02 — Independent approvals HOLD.** Exact final-SHA review for auth/RLS, supplier/financial integrity, serial/stock physical conservation, Android/security. Self-reported PASS from the same author does not equal an independent release approval.
3. **REL-03 — Real end-to-end HOLD.** Full latest combined authenticated Fastify PG18 checkout, original per-batch sale/return, exchange/EMI/payment correction under branch and concurrency, no double ledgers. Scoped synthetic tests are not a complete acceptance.
4. **REL-04 — Device/operator/provider HOLD.** Bluetooth SPP auto-cut, real Android camera/barcode, signed upgrade, merchant pharmacy/legal classification, external payments/SMS and domain activation each require their own evidence.
5. **REL-05 — Whole Version 1 production release HOLD.** Owner forbids release with any already-started unfinished workflow. Before live migration inspect existing automated DB+media backup and signed recovery evidence; do not invent receipts or run repetitive manual backups. After all mandatory business/independent/device gates, stage, merge non-force, deploy and smoke in controlled order. Keep advanced flags OFF until certified.

**Ownership and next work:**
- A00: Integrate all started and finished functional slices in dependency order, preserve current `main` until advanced migrations and complete V1 gates pass, maintain this tracker and publish exact SHAs; no independent production deploy.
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
| A00-109 | A00 Integration | All five latest Agent tips merged; 109/109 isolated PG18 schema, 196 replay/restore, 73 restricted function bodies, 49 private trigger checks and Web/API build PASS | QA_ONLY; all #1–109 unnumbered, no production migration/feature activation | Independent exact-final-SHA security/finance/stock and Android evidence plus forward numbered migration governance | merged source 342e6fcb; handoff A00-AGENTS1-5-COMBINED109 |
| PACK-COGS | Agent A | One-transaction original physical pack movement/COGS witness, 3/3 native with proper scoped mode, rollback proof | QA_ONLY integrated | Internal G10 exchange credit/cash and source final transaction settlement, no synthetic bank equivalence | Agent A a49dad1f |
| EMI-WARRANTY | Agent 2 | Owner-only warranty preflight, original EMI collection/return/recorded refund history, owner cancellation, fresh statement; Chrome 5/5 | QA_ONLY; no ACTIVE replacement post | Real ACTIVE G16 warranty/exchange/upgrade/downgrade plus EMI invoice reallocation, physical device and complete negative tests | Agent 2 84b16b7c |
| PHARMACY-BULK-HOLD | Agent C | Owner-selected 1–25 original lots atomically held, exact retry, 19/19 native and focused Chromium | QA_ONLY original protected lot writer | Integrated reserve/handover/customer return, generic expiry/review and actual regulated operator sign-off | Agent C 1bc5e787 |
| PHARMACY-RECALL | Agent 4 | Original affected-invoice owner trace plus actual owner-only immutable manual contact receipt; native PostgreSQL signed receipt, wrong source/role and replay PASS | QA_ONLY; explicitly NOT a phone call/SMS/notification | Original complete pharmacy reservation/handover/customer return, real optional contact provider/delivery and regulated acceptance | Agent 4 8d93c8f6 |
| G16-CUSTODY | Agent 1 | Agent D origin recovery preserved; source-only and destination-only branch receiving permissions and minimal directory merged; Chrome 3/3 PASS | QA_ONLY; branch reported actual 38/38 native before A00 merge | Merchant witnessed branch cutover, final stock/pack/serial crossmodule atomic transactions, native device QA | Agent 1 3ebe3a92 |
| PHARMACY-POSTING | Agent 4 + G16 | Original FEFO, supplier return, quarantine, bulk hold and manual contact audit in isolated real PostgreSQL PASS | IN_PROGRESS / QA_ONLY | Original lot reservation → handover/release → expiry and customer/partial return with invoice/COGS/refund in one ledger; actual regulated operator certification | Agent 4 8d93c8f6 |
| G10-ACTIVE | Agents 2 + 3 + 1 | Legacy quote, owner preflight, physical original pack/COGS proof; EMI history aligned | OPEN / P0 | One atomic ACTIVE source return+new serial/invoice+exchange credit/extra collection/cash refund and original warranty/EMI source reconciliation | Agents 2 84b16b7c, 3 d029026a |
| PAYMENT-CORRECTION | Agent 3 | Review/withdrawal plus ACTUAL owner manual BANK/MOBILE amount correction: immutable original signed negative journal, due/refund cap, replay, next-day report tested in PG18 | PARTIAL / QA_ONLY; wrong method, CASH, refund/drawer and provider settlement still OPEN | Complete all started correction and original cash payout variations, end-to-end historical accounting and independent finance audit | Agent 3 d029026a |
| MIG-P0 | Dedicated migration owner + A00 | Synthetic 196 QA entries and source 87 unchanged, rollback/replay/restore/hash drift PASS | BLOCKED: original installed customer DB histories and forward numbers not certified | Read-only actual installed ledgers, collision-free forward admission and independent final production restore proof | A00 109 synthetic checkpoint |
| QA-FINAL | Agent 5 | Independent NO-GO certificate at A00 6dbca238; older scoped tests 85 PASS/1 SKIP, Android preflight failed due to absent generated asset | BLOCKED; no independent final 109 exact-SHA acceptance | Clean final SHA full PG/RLS/finance, hardware emulator, real supported printers/camera, restoration and merchant signoff | Agent 5 207c4fab |
| HARDWARE-RELEASE | Android owner + Merchant | Web + Android shared source and earlier emulator evidence | EXTERNAL_HOLD | Real Bluetooth SPP auto-cut, native camera/scan, signed APK and customer receipt merchant acceptance | pending |

## Branch review rules / why not all branches can go directly to main

A00 combined advanced source changes over a thousand paths, including original billing, stock, financial and auth consumers, and **109 NOT_ADMITTED SQL proposals**. Merging all by ancestry without final migration/settlement/tenant verification would create unavailable table/function calls and false-positive buttons in production. The reviewed completed V1 date filter is in main. A/B/C/D/E new partial software is **merged into advanced A00 integration and pushed**, not released. Older D 89/93/97/101 and prior A source branches are historical/divergent and must be compared with latest successors rather than blindly merged; older Android Google auth/history is held pending actual Android security/upgrade and API denial tests. Full SHA/ancestor census lives in OZZYL-BRANCH-REVIEW-20261123-BN.md.

## Distinct large Agent assignments (implementation, not another planning-only cycle)

- **Agent 4 — Pharmacy P0:** canonical source lot identity -> reserve/FEFO/partial handover/expiry/partial return/reversal, exact current branch/location, one original inventory/COGS writer; real tenant+wrong-location+concurrency PG test and authenticated browser. Implement and hand off a runnable patch.
- **Agent 3 — Finance P0:** finish original manual BANK/MOBILE correction for wrong method/CASH and remaining genuine payouts, plus G10 exchange credit and downgrade cash through original restricted payout/settlement authority. Reconcile 100% exact integer money, drawers, customer/supplier dues and historical reports; no second cash ledger.
- **Agent 2 — Serial/Electronics P0:** ACTIVE warranty replacement/physical handback/exchange with old+new serial and original quote/claim, approved coverage, partial returns/IMEI, MSI/EMI adjustment and owner/cashier denial. Partner C and D; not a second independent exchange invoice engine.
- **Agent 1 (with D lineage) — Pack + G16 P0:** owner-approved real opening source, whole/partial physical transfer, quarantine/loss/return, pack/serial conservation, crossbranch sale/fulfillment/receipt, and original cost proof; no duplicate stock and immutable movement receipts.
- **Agent 5 — independent security/release:** run full final exact SHA source/API/PG18+RLS/Chrome/Android with actual authenticated users and negative money/stock tests; classify SKIP and BLOCK with evidence; do not self-certify or rewrite acceptance to PASS.
- **Migration owner / A00:** inspect every actual installed ledger **read-only**, resolve version collision, admit forward-only SQL if fully reviewed, stage source, then independently safe main merge / Docker deployment. Keep all advanced feature flags OFF until relevant acceptance passes.

Next update must record exact work ID, branch/head, status, test command+result, unresolved blockers and final merge/deploy SHA. No false completion on an unapproved software simulation.
