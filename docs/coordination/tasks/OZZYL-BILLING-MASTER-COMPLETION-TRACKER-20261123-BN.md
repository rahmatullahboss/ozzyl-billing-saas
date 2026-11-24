# Ozzyl Billing — Full Project Completion & Release Tracker

**Review date:** 2026-11-23 · **Repository:** rahmatullahboss/ozzyl-billing-saas

## Source truth / release boundaries

- Reviewed remote main at the start of the five-agent merge: 730f40052bd28aa1c6611d877d3eabe00422b5b5. Main is the V1 source baseline; exact live production SHA has not been certified. A00 source of five-Agent merged implementation is recorded in A00-AGENTS1-5-COMBINED109-INTEGRATION-20261123-BN.md.
- Integrated advanced source: the previous 107-candidate checkpoint was expanded by merges of Agents 1–5 and subsequent Agent 1/2/3 commits through source `399d5d1558446aa9c2b5cb7c8455b6085d66d3f3`. 110/110 disposable PostgreSQL 18, 197-entry populated migration rehearsal, 74 restricted functions and 49 private trigger checks PASS; original 87 registered migration source entries remain unchanged. No production SQL admission. See A00-AGENTS1-5-COMBINED109-INTEGRATION-20261123-BN.md.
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
| ADV-07 | Actual payment correction and method correction | PARTIAL / QA_ONLY | Manual BANK↔MOBILE recorded amount correction and reclassification now post original-journal compensating negative or equal −old/+new pair; PG18 rollback/replay/branch report PASS. CASH, physical refund/drawer, other method changes and independent finance signoff OPEN | P0 |
| ADV-08 | Electronics serial/IMEI, warranty repair/exchange, EMI | PARTIAL / QA_ONLY | EMI return/refund/cancellation and signed correction REVIEW_REQUIRED → owner reschedule + fresh statement implemented, Chromium 6/6 PASS. Actual ACTIVE warranty replacement, cross-invoice exchange EMI adjustment and device acceptance OPEN | P0 |
| ADV-09 | Full audited net P&L and lifetime customer/supplier reconciliation | PARTIAL | Reconcile revenue, returns, original WAC/COGS, expenses and unknown cost without fabricating zero | P0/P1 |
| ADV-10 | Coupons/campaigns/loyalty, persistent carts, manual provider reconciliation | PARTIAL | Actual canonical checkout + consent/STOP + signed provider settlement separate approval | P1 |
| ADV-11 | Public storefront, courier, customer invoice link, merchant domain | PARTIAL | Actual provider pickup/return/settlement, DNS/TLS and tenant host proof | P1 |
| ADV-12 | G15 offline nonfinancial drafts | PARTIAL | Offline financial sale NOT authorized without device journal, revocation and server revalidation | P2 |
| ADV-13 | SMS/reminders, subscription autocharge and real payment gateway | EXTERNAL_HOLD | Genuine provider credentials, cost/consent, signed callback and real reconciliation | P2 |
| ADV-14 | 6–7 core UI languages and true POS multicurrency | OPEN | Exact FX ledger/refund and receipt glyph coverage; BN/EN and BDT core remain | P2 |

## Release blockers and required execution order

1. **REL-01 — Migration governance HOLD.** Read actual installed migration SHA/versions across applicable installations (without making live writes), resolve historical 087+ collisions by additive bridges, reserve unique forward-only numbers. All 110 SQL candidates are QA_ONLY/NOT_ADMITTED; original 87 registered migrations untouched.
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
| A00-110 | A00 Integration | Five Agent tips plus Agent 1/2/3 continuation merged; 110/110 isolated PG18, 197 replay/restore, 74 restricted function bodies and 49 private trigger checks, final Web/API build PASS | QA_ONLY; all #1–110 unnumbered, no production migration/feature activation | Independent clean final-SHA, full active finance/pharmacy/stock and Android/hardware evidence plus numbered migration governance | merged source 399d5d15; handoff A00-AGENTS110-FINANCE-EMI-CUSTODY |
| PACK-COGS | Agent A | One-transaction original physical pack movement/COGS witness, 3/3 native with proper scoped mode, rollback proof | QA_ONLY integrated | Internal G10 exchange credit/cash and source final transaction settlement, no synthetic bank equivalence | Agent A a49dad1f |
| EMI-WARRANTY | Agent 2 | Owner preflight, EMI cancellation/history, signed-correction REVIEW_REQUIRED and owner reschedule, Chrome 6/6 | QA_ONLY; no ACTIVE replacement post | ACTIVE G16 warranty/exchange/upgrade/downgrade with exact serial/EMI accounting, device and independent tests | Agent 2 579752ee |
| PHARMACY-BULK-HOLD | Agent C | Owner-selected 1–25 original lots atomically held, exact retry, 19/19 native and focused Chromium | QA_ONLY original protected lot writer | Integrated reserve/handover/customer return, generic expiry/review and actual regulated operator sign-off | Agent C 1bc5e787 |
| PHARMACY-RECALL | Agent 4 | Original affected-invoice owner trace plus actual owner-only immutable manual contact receipt; native PostgreSQL signed receipt, wrong source/role and replay PASS | QA_ONLY; explicitly NOT a phone call/SMS/notification | Original complete pharmacy reservation/handover/customer return, real optional contact provider/delivery and regulated acceptance | Agent 4 8d93c8f6 |
| G16-CUSTODY | Agent 1 | Agent D origin recovery preserved; independent source-only/destination-only PG/HTTP evidence added, Chrome 3/3 PASS on merged source | QA_ONLY; independent final-sha device and fully combined branch authority pending | Merchant witnessed opening, cross-module stock/pack/serial/batch atomic authorizations, Android scanner | Agent 1 78c01e11 |
| PHARMACY-POSTING | Agent 4 + G16 | Original FEFO, supplier return, quarantine, bulk hold and manual contact audit in isolated real PostgreSQL PASS | IN_PROGRESS / QA_ONLY | Original lot reservation → handover/release → expiry and customer/partial return with invoice/COGS/refund in one ledger; actual regulated operator certification | Agent 4 8d93c8f6 |
| G10-ACTIVE | Agents 2 + 3 + 1 | Legacy quote, owner preflight, physical original pack/COGS proof; corrected EMI history does not substitute actual exchange posting | OPEN / P0 | One atomic ACTIVE source return+new serial/invoice+exchange credit/extra collection/cash refund and original warranty/EMI reconciliation | Agents 2 579752ee, 3 fb7e9cd6 |
| PAYMENT-CORRECTION | Agent 3 | Actual manual BANK/MOBILE amount reduction and BANK↔MOBILE equal negative/positive pair on original journal, due and method attribution with PG18 rollback/concurrent replay PASS | PARTIAL / QA_ONLY; CASH, non-manual channel and physical refund/drawer still OPEN | Complete required actual cash/payout/settlement variations and independent multi-period finance acceptance | Agent 3 fb7e9cd6 |
| MIG-P0 | Dedicated migration owner + A00 | Synthetic 197 QA entries, original 87 untouched, rollback/replay/restore/hash drift PASS | BLOCKED: all installed histories/forward numbers not certified | Read-only installed ledgers, collision-free forward admission and independent production recovery proof | A00 110 synthetic checkpoint |
| QA-FINAL | Agent 5 | Independent NO-GO certificate at A00 6dbca238; older scoped tests 85 PASS/1 SKIP, Android preflight failed due to absent generated asset | BLOCKED; no independent final 109 exact-SHA acceptance | Clean final SHA full PG/RLS/finance, hardware emulator, real supported printers/camera, restoration and merchant signoff | Agent 5 207c4fab |
| HARDWARE-RELEASE | Android owner + Merchant | Web + Android shared source and earlier emulator evidence | EXTERNAL_HOLD | Real Bluetooth SPP auto-cut, native camera/scan, signed APK and customer receipt merchant acceptance | pending |

## Branch review rules / why not all branches can go directly to main

A00 combined advanced source changes over a thousand paths, including original billing, stock, financial and auth consumers, and **110 NOT_ADMITTED SQL proposals**. Merging all by ancestry without final migration/settlement/tenant verification would create unavailable table/function calls and false-positive buttons in production. The reviewed completed V1 date filter is in main. A/B/C/D/E new partial software is **merged into advanced A00 integration and pushed**, not released. Older D 89/93/97/101 and prior A source branches are historical/divergent and must be compared with latest successors rather than blindly merged; older Android Google auth/history is held pending actual Android security/upgrade and API denial tests. Full SHA/ancestor census lives in OZZYL-BRANCH-REVIEW-20261123-BN.md.

## Distinct large Agent assignments (implementation, not another planning-only cycle)

- **Agent 4 — Pharmacy P0:** canonical source lot identity -> reserve/FEFO/partial handover/expiry/partial return/reversal, exact current branch/location, one original inventory/COGS writer; real tenant+wrong-location+concurrency PG test and authenticated browser. Implement and hand off a runnable patch.
- **Agent 3 — Finance P0:** finish original manual BANK/MOBILE correction for wrong method/CASH and remaining genuine payouts, plus G10 exchange credit and downgrade cash through original restricted payout/settlement authority. Reconcile 100% exact integer money, drawers, customer/supplier dues and historical reports; no second cash ledger.
- **Agent 2 — Serial/Electronics P0:** ACTIVE warranty replacement/physical handback/exchange with old+new serial and original quote/claim, approved coverage, partial returns/IMEI, MSI/EMI adjustment and owner/cashier denial. Partner C and D; not a second independent exchange invoice engine.
- **Agent 1 (with D lineage) — Pack + G16 P0:** owner-approved real opening source, whole/partial physical transfer, quarantine/loss/return, pack/serial conservation, crossbranch sale/fulfillment/receipt, and original cost proof; no duplicate stock and immutable movement receipts.
- **Agent 5 — independent security/release:** run full final exact SHA source/API/PG18+RLS/Chrome/Android with actual authenticated users and negative money/stock tests; classify SKIP and BLOCK with evidence; do not self-certify or rewrite acceptance to PASS.
- **Migration owner / A00:** inspect every actual installed ledger **read-only**, resolve version collision, admit forward-only SQL if fully reviewed, stage source, then independently safe main merge / Docker deployment. Keep all advanced feature flags OFF until relevant acceptance passes.

Next update must record exact work ID, branch/head, status, test command+result, unresolved blockers and final merge/deploy SHA. No false completion on an unapproved software simulation.

## A00 follow-up — same-day ancestry and divergent-patch review

- **Confirmed safe merge into A00:** `33cbf8c5c3a50255335ef5a239959724c4985518` merged the two 2026-11-23 main-only documentation commits as a no-tree-change two-parent commit (three matching Git blobs; old 110-source integration tree retained). GitHub `main...integration` changed from diverged (928 ahead / 2 behind) to **929 ahead / 0 behind** immediately after the merge. No main update, migration, feature activation or production deployment.
- **Follow-up source audit:** `A00-DIVERGENT-BRANCH-RECONCILIATION-20261123-BN.md` records old Agent A/D patch lineage and exact blob checks. D-97 original HTTP QA file and SEC-P0 pack SQL/ACL source test are byte-identical in current A00. Historic Agent A pack-loss and mixed-return SQL paths are not directly on the latest A00: current manifest uses later candidates #65, #37 and #90. They are **POTENTIAL_SUCCESSORS / EXACT PARITY NOT PROVEN**, not automatic missing-patch approvals.
- **Unresolved Android branch:** old Google bill history/auth PR #113 remains divergent, requiring security and real-device acceptance. Do not merge native auth code blindly.
- **Risk-based release next gate:** actual scoped clean-final-SHA PG18 negative/rollback tests for current whole-pack transfer loss and mixed full/partial return, D-89 historical remote custody and the unfinished ACTIVE G10 + pharmacy posting. Independent QA/device, forward-only migration admission and production backup/recovery still HOLD. No V2 deferral.

## 2026-11-24 A00 narrow source integration checkpoint

**Authoritative integration head:** `6ee4fd0af8efa6f8679a987d450dc39e8aad26a9` after four A00 commits from `4bc3a5cf`. This is **QA-only integration, NOT main/production release**. The original registered 87 migrations and the A00 ordered 110 NOT_ADMITTED SQL candidates are unchanged. Shared local dirty work was not touched.

| A00 commit | Exact included source and provenance | Independently performed or reviewed acceptance | Remaining |
| --- | --- | --- | --- |
| `823af422` | Exact one-line `src/app.ts` mixed-bundle expanded serial-line fix, byte-equivalent to Agent1 `7c8e5545` | Agent1 original authenticated PG18 bundle 10/10 reported PASS; source line equivalence verified before A00 write | Exact combined-SHA original-billing regression |
| `553ce213` | Agent1 `a3a323b6` atomic authenticated native scanner batch + quote guards; `web/main.tsx`, `web/retail/native-scanner-cart.ts`, tests and handoff | A00 integrator independently reran source-focused scanner 11/11 PASS and Agent1 branch `npm run typecheck` PASS; no overlapping prior A00 file changes | Real camera/scanner/BT print and exact combined-SHA |
| `a3f08596` | Agent3 `ad310b99` original finance period/report/operating result read-source and historical refund-allocation-as-of cutoff; exact 6 changed files, no cash/SQL writer | Source-base equality reviewed; Agent3 actual PG18 negative and recovery evidence exists; **not** independently rerun on this combined SHA | Review finance-period and cross-branch report as-of cutoff on final SHA |
| `6ee4fd0a` | Two-parent merge of **pinned** Agent2 `d4fba166` with no SQL: exact 17 code/test/doc files, original G10/EMI receipt audit and warranty preflight source | Integrator independently executed Agent2 focused 47/47 PASS and `npm run typecheck` PASS on isolated Agent2 checkout. Source file overlap against A00 was zero. | Genuine ACTIVE G16 original serial+money+EMI POST still BLOCKED; final same-SHA acceptance |

**No duplicate-work rule for next Agents:** do not reimplement the four fixes now present in A00. Agent1 latest source branch additionally proposes **one-sided serial/pack transfer successor SQL** and separate tracked mixed-return QA; only its original scanner patch was copied. Agent1 other branch's exact mixed-bundle one-line fix was copied but not its historical QA docs/assertion. Agent2 branch advanced **beyond pinned `d4fba166`** with a separate funded-return SQL proposal; do not call that new candidate integrated. Agent3 CASH correction and cash shift UI are stacked draft PRs **#126 → #127 → #128**; the content of #126's six source/test/doc paths is already adopted into A00, but its PR ancestry was not merged. Review only still-missing delta, not another blind PR replay. Agent4 five current pharmacy claims/handover/partial release/return/expiry unnumbered candidates are on its task branch, **not admitted**. Independent Agent5 QA v0.2 is a previous-SHA NO-GO, not a final `6ee4fd0a` certification.

**P0 remaining:** physical stock/pack one-sided SQL/security and real merchant opening, actual ACTIVE G16 warranty/exchange settlement, original CASH correction and source-linked retail coverage, Pharmacy G16 claimed-lot end-to-end under combined writers, original whole-lifetime net P/L and finance/stock/COGS parity, all-installation forward-only migration numbering, independent exact-final-SHA PostgreSQL/Fastify/Chromium/Android, physical scanner/printer/provider/operator signoffs, automatic DB+media recovery applicability. Do not promote newer unadmitted SQL or deploy until applicable gates pass. No silent V2 deferral.

## 2026-11-24 CASH/Pharmacy QA staging and scanner limit checkpoint

**Canonical QA-only A00 head before this tracker update:** `888a9dd9574f3801da8d3d910025e4537dfe3547`. Original registered 87 migrations and the established 110-ordered candidate SHA manifest are unchanged; **no new numbered SQL, production application, feature activation, main merge or live deploy**.

| Commit | Source-first integration | Exact result / restriction |
| --- | --- | --- |
| `36644aa7` + `9e36faf2` | Agent 1 exact 50-line mixed unit/scale scan bound; maintained already merged atomic native scanner code | Source branch `c6229ace` adapted to current `web/main.tsx` without replacing newer scanner; exact helper + tests copied. Independent Agent 1 local **15/15 tests PASS**, TypeScript **PASS**; exact final combined SHA still awaits acceptance |
| `a7df0f9f` | 14 Agent 4 source, Fastify test, handoff and five **UNNUMBERED / NOT_ADMITTED** pharmacy claim, handover, partial release, customer return and owner expiry SQL proposals | Agent4 `e533d7ca` included one-sided claimed supplier-return/lot transfer safety. Local `npm run test:pharmacy:source` **49/49 PASS** and typecheck **PASS**. Agent4 reported disposable authenticated PG18 **27/27 PASS** on own branch; not independently rerun at combined SHA. A00 branch takes only nonoverlapping changed files, retaining original 110 manifest |
| `08544459` | Agent 1 proposed **UNNUMBERED / NOT_ADMITTED** one-sided serial/pack custody successor + exact historical pack QA scripts | Source-only DISPATCH/destination-only RECEIVE PG18 tests reported by Agent 1; no migration manifest admission, no production SQL; final source/role ACL review required |
| `888a9dd9` | Agent 3 stacked PR #127/#128 unique 23 source/test/UI/doc paths including original CASH recording correction + shift presentation and one **UNNUMBERED / NOT_ADMITTED** successor | Prior refund reporting parity from PR #126 already in A00 `a3f08596`, so no duplicate source. Agent 3 reported original PG18/Chrome PASS; independent exact combined QA not yet run. Original CASH shift writer remains gated by an unadmitted schema; ordinary immediate `CASH_SALE` correction is still unverified/possibly missing |

**Current staged but unadmitted additions:** A00 contains **7** additional unnumbered successor SQL files (Agent1 one-sided 1 + Agent3 CASH 1 + Agent4 Pharmacy 5) beyond the still-pinned original 110-candidate manifest. Agent 2's newer legacy funded/positive-backed exchange SQL proposals are **not integrated**. Do not mistake staged file presence for schema admission or executable production capability.

**Remaining P0 by accountability:** Agent 2 must finish one genuine **ACTIVE G16 serial/warranty physical + financial + signed EMI POST**, not just legacy G10 paid-backed exchange; its latest branch `ac188457` adds advisory original source-location/financial quote but explicitly retains the incompatible app-versus-restricted-login original writer session guards. Agent 3/A00 must certify multi-source original CASH/Bank/Mobile correction and resolve ordinary immediate `CASH_SALE` support if required. Agent 4/A00 must certify five source-matched Pharmacy successors in approved forward-only order with concurrent reserved-lot supplier returns/transfer, exact refund/COGS, wrong actor/tenant and real operator inspection. Agent 1/A00 must prove one-sided serial writer permissions and original multi-pack historical acceptance against #65/#37/#90. Agent 6 must independently plan collision-free forward migrations against real installed ledgers, least privilege, immutable checksums, backup/recovery. Agent 5 must independently run exact clean final-SHA real PG18/Fastify/Chromium/Android and separate physical merchant/device/provider evidence. All still under V1 **RELEASE HOLD**; no V2 deferral.

**Concurrent source rule:** Agents must fetch this A00 tip and classify `ALREADY_INTEGRATED` versus genuinely missing before continuing. Do not remerge Agent1 scanner/stock-guard, Agent3 CASH changes, or Agent4 five proposals just because their original task branches are divergent. Stage source ≠ admit SQL ≠ production release.

## A00 isolated qualified-slice continuation — 2026-11-24

**Reconciliation base:** remote A00 `ce23d5ac8e71bb4dd02ced0e4c7d33fc68f165be`. The pre-existing dirty checkout at `/data/pos/ozzyl-a00-final-complete-20261122` (uncommitted `src/retail/purchase-routes.ts`, 47 local commits behind) remains untouched. Qualified changes are applied in a separate worktree and **do not constitute main/production release**.

| Slice | Source and A00 integration commit | Actual A00-local evidence | State and remaining gates |
| --- | --- | --- | --- |
| A1-HISTORICAL-QA | Agent 1 exact `2638f790164000f8809180a4d5934838f18a09b0` docs-only handoff; isolated integration `a1fe5337` | `node --test tests/sec-p0-serial-pack-acl.test.mjs` **3 PASS / 0 FAIL / 0 SKIP** in the clean isolated integration checkout. Agent 1 reported disposable PG18 original 9/9, 13/13, 3/3, 6/6, 10/10; these **are not independently rerun or final certified** | **EVIDENCE_ONLY / QA_ONLY**. No feature rewrite, no changes to original 87 or pinned 110 candidates, no SQL admission. Exact final-SHA original-source PG18/role tests, installed ledgers, physical merchant acceptance and Android hardware still HOLD |

**Remaining P0:** ACTIVE G16 warranty/serial + original cash/credit/refund and signed EMI atomic POST; original immediate CASH retail method correction and paid multi-source refund; canonical Pharmacy paid partial return and original supplier/claimed batch concurrency; audited lifetime COGS/P&L; migration number/ledger approval; independent combined clean SHA PostgreSQL/Fastify/Chromium/Android and external hardware/operator/recovery evidence. Agent 2 divergent branch is not authorized for whole-branch merge; Agent 3 immediate retail proposal has an extra NOT_ADMITTED SQL successor; Agent 4 UI handover fix requires A00 review and affected exact-source QA before acceptance.

**Release decision: NO-GO.** No `main` merge, production migration, advanced activation or deploy from this checkpoint.

