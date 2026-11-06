# Ozzyl Billing SaaS — MASTER TRACKING (2026-11-06, Asia/Dhaka)

**Owner goal:** Complete the current lightweight Billing SaaS: Customer Management, simple instant checkout, optional credit/advance, installments, reserved stock, partial/later handover, accurate reports, production QA and safe deployment. Keep Fastify/React/PostgreSQL monolith; no new worker/ledger/microservice.

## Source of truth and concurrent-work rules
- Project: `rahmatullahboss/ozzyl-billing-saas`.
- Frozen **initial** main: `c005ad0`. **Current deployed application code: `d0fe4ef` (verified 2026-11-06)**; later GitHub source commits are NOT automatically live and docs-only commits do not require app redeployment.
- Historical development branch: `integration/retail-customer-orders-master-20261106`. Independently reviewed QA branch `qa/order-credit-independent-final-20261106`; production release documented in `52-20261106-CUSTOMER-CREDIT-DELIVERY-PRODUCTION-RELEASE-BN.md`.
- Source candidate for existing order+customer implementation: `feat/customer-management-20261106` at `ff89152`; isolated QA fix candidate `verify/customer-qa-20261106` at `9ea8521`. Do not overwrite their commits or files.
- Existing live runtime baseline at start: Discount+Retail code `0a1361f`, running healthy.
- `main`/remote/live must be checked again before any merge/deploy. Do not touch other agents' worktrees, screenshots, secrets or customer data.
- Live schema contains **021 discounts, 022 Customer Management and 023 Credit/Delivery**; versioned migration ledger has **19 entries**. Historical 021 order draft was renumbered to 023 without replacing discount.
- QA source state is NOT a production-deployment assertion. Preserve status for every item individually.

## Live task ledger

| ID | Priority | Work | State | Source/evidence | Blocker/next action |
|---|---|---|---|---|---|
| P00 | P0 | Freeze base / isolated worktree / task tracking | DONE | Base `c005ad0`; production release `347a69a` | Keep release evidence current |
| P01 | P0 | Customer directory / required mobile / optional address / existing invoice identity | DEPLOYED | Migration 022 live; browser and API tests PASS; running assets verified | Physical user UAT pending |
| P02 | P0 | Optional credit: 0/partial/full payment, due collection | DEPLOYED | 023 live; real PG + tracked order Chrome PASS | User operational UAT pending |
| P03 | P0 | Reservation and later/partial physical handovers | DEPLOYED | Native PG stock/reservation/concurrency and 2+3 handover PASS | Real device/operational UAT pending |
| P04 | P0 | Customer/order invoice receipts, owner reports, cashier restrictions, print Settings parity | DEPLOYED | 23 independently run browser tests; live assets; unauthorized endpoints 401 | Physical printer UAT pending |
| P05 | P0 | Advanced checkout discount compatibility & print-only design selector | DEPLOYED | Discount/print/credit compatibility and saved A5 tests PASS | Hardware margin checks pending |
| P06 | P0 | Legacy instant sale and refund/void, expense, tax OFF, tenant separation | DEPLOYED WITH QA | Independent disposable PG 94 PASS / 4 SKIP; 23 Chrome PASS; live 19 FORCE-RLS | Live synthetic finance writes intentionally not run |
| P07 | P1 | F1 versioned migrations/checksum/advisory lock | DEPLOYED · F1 CODE DONE | Live ledger 19; 022/023 applied with checksum+advisory transaction; restored replay twice PASS | Continue operational monitoring |
| P08 | P1 | F2 recovery: DB, role/grants, RLS, media and financial accounting | DB RESTORE VERIFIED · MEDIA PARTIAL | Safety+cost post-deploy archive 17:06:11Z, 16 hashes, 19 FORCE-RLS, remote checksum & restore PASS | Nonempty real media/PITR/RTO pending |
| P09 | P1 | F3/F4 reporting consistency and payment/refund event date | PARTIAL FIX (LOCAL) | Report mixed-date test PASS; byPayment real collection dates; read snapshot RR | Distinct dated refund outflows, full F4 acceptance pending |
| P10 | P2 | F5–F9 remaining safeguards | OPEN | docs/50 | Separate scoped acceptance; no unapproved architecture |
| P11 | P0 | Typecheck, build, PostgreSQL, browser, security & independent QA | INDEPENDENT QA PASS | Exact live source `d0fe4ef`: 98 PASS / 0 FAIL / 4 SKIP; 17 Retail Chrome, 6 tracked Chrome, 1 product-focused Chrome; specialized R02/R06/R09 8/8; build/ops/audit PASS | Hardware and omitted opt-in suites not falsely certified |
| P12 | P0 | Encrypted production R2 backup, independent restore, migration preflight | PASS | Fresh before/after R2 archives; checksum MATCH; restored-migration double run; 10 invoices & 16 post fingerprints intact | Media nonempty pending |
| P13 | P0 | Non-force main merge, source backup push, controlled production deploy | DONE | Initial `347a69a` live migration 022/023; safety+cost `d0fe4ef` app-only recreate, no new SQL | Rollback image preserved |
| P14 | P0 | Post-deploy ready/public signup/RLS/backups/rollback | PASS WITH LIMITATIONS | App/postgres Healthy, signup 200, trial15, unauthenticated endpoints401, R2 restore and independent two-tenant RLS PASS | Hardware/media/RTO/email alert remaining |
| P15 | P0 | Tracked refund guard + historical receipt print | DEPLOYED + PUBLIC SMOKE PASS | Live `16be70f` in deployed `d0fe4ef` image; both refund/tax guard strings confirmed; PG 98 PASS + 6 tracked Chrome | Paid tracked refunds/returns remain intentionally unsupported |
| P16 | P1 | Product cost in ordinary product entry | DEPLOYED + ISOLATED ROLE QA PASS | Live image `d0fe4ef` includes owner cost entry; dedicated PostgreSQL 1/1 and product Chrome 1/1 | Real Owner/Cashier authenticated production UAT remains |
| P17 | P1 | Comparison with Square, Shopify and Lightspeed | DOCUMENTED | docs/57-20261106-POS-COMPETITOR-UX-GAP-REVIEW-BN.md | Proposals are not implementation |
| P18 | P1 | F4 cash-flow dates and F8 invoice-counter RLS | ISOLATED QA PASS; NOT DEPLOYED | sql/024 invoice-sequences FORCE RLS; payment/refund event dates separated; 100 PASS / 4 SKIP / 0 FAIL | New encrypted production R2 backup, restored-copy rehearsal and live migration required |
| P19 | P1 | Customer keyboard lookup, staff UI, due/delivery filters | ISOLATED QA PASS; NOT DEPLOYED | Finance+UX integrated disposable PG 100 PASS / 4 SKIP; 5 UX Chrome PASS; build/restore/audit PASS | Physical UAT and new release gate remain |
| P20 | P1 | Inline category in Product Entry, saved with cost/price/stock | QA PASS; NOT YET LIVE | Optional categoryId in existing product POST/PATCH, shop+active category validation, atomic save, audit; dedicated PG & 5 Chrome PASS | Final commit/main push and fresh production release gate |

## New integrated candidate QA (2026-11-06)
- Finance+UX candidate includes additive **024** invoice counter RLS; never modify historical 021–023. Isolated 20-version migration applied then no-op re-run; 22 restored QA tables and 17 forced-RLS entries; 100 PASS / 4 environment-gated SKIP / 0 FAIL.
- Product Entry now saves category/cost/price/initial stock in one atomic request. Cross-shop/archived category denied; existing PATCH preserving category/cost, explicit category clear, owner-only cost and category-change audit tested in dedicated PostgreSQL R01. Five Chrome QA scenarios PASS (Customer/Staff/Due/Print/Refund/Product).
- A full QA run was interrupted by PostgreSQL 53100 **No space left on device** when /data reached 100%; only generated dependencies in an earlier worktree were removed. No database, media object, backup or production data deleted. Following available disk recovery, fresh disposable full QA was run again: **100 PASS, 4 SKIP, 0 FAIL**, with independent local restore PASS. Treat near-full /data as a production capacity/reliability blocker to review separately.
- Current **local QA** does not prove encrypted R2 backup freshness or certify production rollout of 024. Strict live release gate remains fresh encrypted DB+media backup, isolated restore, disk headroom, controlled migration, app restart, public and tenant permission probes.

## Financial and UX invariants
- Normal sale defaults full paid and immediate delivery; extra fields only in optional advanced path.
- Customer name+phone mandatory on **new** bill; address optional, shop-scoped, old invoices remain unchanged.
- Original invoice numbers, discount/tax, payments, stock and audit evidence immutable. Server computes all amounts in integer poisha; idempotent retries must not duplicate charges, stock movements or deliveries.
- Cashier can only see own today bills; Owner-only historic dues/refunds/expenses/reports.
- Delivery and payment are independent. Stock is reserved before handover and decreases physically at handover; instant legacy sales cannot consume reserved stock.
- Print paper and template are chosen under Settings, not inside invoice preview.

## Evidence log
- 2026-11-06: Verified latest main `c005ad0`; Customer Directory now merged into local main; original `feat/customer-management-20261106` also contains order branch. Old deployed image reported `0a1361f`; live recertification pending.
- 2026-11-06: Isolated order integration used existing Customer module from main; old branch merge conflicts reconciled without overwriting main customer code. New order migration assigned **023**; app routes/stock/discount/Settings-only print integrated.
- 2026-11-06: QA `npm ci` PASS; `npm run qa:prepare` PASS; `npm run typecheck` PASS; `npm test` **83 PASS 12 SKIP 0 FAIL**; `npm run build` PASS; `npm run restore:qa` PASS (local, offsiteBackup=false); `npm run test:ops` **4/4 PASS**; `npm audit --omit=dev --audit-level=high` **0 vulnerabilities**.
- 2026-11-06: Five native Chrome tracked-order tests **5/5 PASS**: full/partial/no-payment, 2-stage handover, 320/390px, saved A5 paper, tenant/cashier access. Auth QA-only test now waits for logout completion before invite navigation.
- 2026-11-06: F3/F4 mixed-date Sales Report mismatch fixed in actual SQL; Sales Report multi-query snapshot now READ COMMITTED → opt-in REPEATABLE READ; order reports use same snapshot. Original refund outflow by refund-date remains OPEN.
- Historical 2026-11-06 pre-release note: Migration 023 had not yet been applied at that stage; **later deployed in `347a69a`**. Physical hardware UAT is still pending.
- 2026-11-06: **44/44 Chrome E2E PASS** in 15 isolated-rate-limit batches (Billing, Customer, Discount, Expense, Retail Refund, tax OFF, Identity, Print, Stock, Subscription, Order/Due/Delivery). This is a combined, local candidate QA result.
- 2026-11-06: F1 migration ledger/advisory lock/checksum migrated **19/19**; corrupted checksum intentionally rejected; competing migrators serialize; 97 tests **85 PASS, 0 FAIL, 12 environment-gated SKIP**; Build, ops 4/4 and npm production audit 0 high vulnerabilities.
- 2026-11-06T14:29:46Z: Fresh **real production DB encrypted archive** generated and uploaded R2 with downloaded checksum MATCH; live media backup reports 0 active references/0 files, R2 encrypted restore PASS for empty snapshot. An independent synthetic single WebP R2 media restore PASS (80 bytes); production media file recovery awaits a nonempty archive.
- 2026-11-06: Latest archive SHA-256 **2ff5486865bab2b48b3a218248ec088ad120de5ea1c2e4d96f64dc476d8d24ab**, 157646 encrypted bytes; disposable production-copy restored with **10 original invoices**, 13 before/after fingerprints unchanged after two migration runs, 19 FORCE-RLS tables, least-privilege app role, two-tenant probe and expense balance PASS. No live DB mutation.
- 2026-11-06: Local `npm run restore:qa` PASS with 39 metrics; its `offsiteBackup=false` refers to the local drill, distinct from the separately verified production R2 backup above.
- 2026-11-06: Dedicated `npm run qa:retail:specialized` PASS: R02 private media **4/4**, R06 audit **3/3**, R09 QA-only tax **1/1**, all on isolated PostgreSQL with **0 SKIP**; no real retail data touched.
- 2026-11-06: Migration history additionally rejects non-prefix gaps; generic suite now **98 total: 86 PASS, 12 environment-gated SKIP, 0 FAIL**; current fresh production-copy rehearsal repeated and PASS.
- 2026-11-06: Earlier separate R10 review at `1314879` and R11 production NO-GO at `9b559eb` are not transferable to a newer RC. They were read; neither constitutes current-SHA production authorization.
- **HISTORICAL APPLICATION RELEASE**: `347a69a`, 19 live migrations, app/Postgres Healthy and isolated R2 restore PASS. See release report 52. A later **safety+cost runtime release `d0fe4ef` is confirmed** in report 58; four environment-gated SKIPs were never counted as PASS.

## Finance hardening wave — branch-scoped tracking (2026-11-06)

**Latest base:** `6ef2665` (later than deployed source `347a69a`). **Candidate branch:** `fix/billing-financial-reports-20261106`. See `53-FINANCE-REFUND-COUNTER-HARDENING-BN.md`.

| ID | Work | Current state | Evidence / next action |
| --- | --- | --- | --- |
| F4 | Separate issue-date sales, payment-date collections and refund-recorded-date | CODE COMPLETE IN CANDIDATE | Historical cash-sale / later bank-recorded-refund PostgreSQL test PASS, CSV method/date and owner UI; release pending |
| F7a | Owner Sales Report exact aggregate safety | CODE COMPLETE IN CANDIDATE | `reportMinor` boundary test PASS; other aggregates remain separately open |
| F8a | FORCE RLS for `invoice_sequences` | CODE COMPLETE IN CANDIDATE | Migration **024**, counter concurrency and cross-tenant denial PASS, production-copy replay twice PASS; live migration pending |
| R15 | Whole-application PG release QA | PASS | 100 tests = 96 PASS, 0 FAIL, 4 environment gated SKIP; 22-table local restore, 17 forced-RLS in local manifest; TypeScript/build/ops/0-high-dependency PASS |
| R16 | Browser QA | PASS WITH SCOPE LIMIT | First 10 non-order batches PASS, refund integration 1/1, **5/5 tracked-order Chrome in fresh disposable PG**; shared long-lived QA PG is stale and not used for order certification |
| R17 | Fresh encrypted R2 release preflight | PASS | Archive `2026-11-06T16-34-10.003Z`; joint PG+empty media R2 restore PASS. Restored copy: 17 identical financial fingerprints, 20 FORCE-RLS, app grants and two-tenant probe PASS |
| R18 | Source commit/main merge/production runtime migration | PENDING | Freeze exact candidate SHA, clean independent checkout review, non-force main/remote and controlled deployment; do not overwrite active other agents |
| R19 | External physical printer/Google UAT; real nonempty media; F3/F5/F6/F7b/F8b/F9 | OPEN SEPARATE | Requires actual devices or separately scoped performance/architecture evidence; no claim of certification |

**Reminder:** This section records a NEW scoped release, not a revision of historical credit/deployment evidence. The earlier `347a69a` deployment remains verified separately.

- 2026-11-06: Parallel safety+product-cost branch arrived in `main` as `16be70f` (tracked-order refunds and receipt history) and `d0fe4ef` (owner product cost-entry improvements). Those are preserved in the new merged finance candidate; focused safety 98 PASS / 4 gated SKIP, 6/6 Chrome and owner-cost PG 1/1 were previously recorded by that branch. Shared QA DB's `handover_read` grant is stale, so release evidence uses fresh isolated databases. See review 57.
- 2026-11-06: **SAFETY + COST PRODUCTION ROLLOUT `d0fe4ef`**: 98 PASS, 0 FAIL, 4 gated SKIP in disposable PostgreSQL; Retail Chrome 17/17 in bounded individual runs, Orders/Customer Chrome 6/6, product-focused Chrome 1/1, specialized media/audit/tax 8/8. Build, ops 4/4, dependency audit PASS; independent narrow R11 review GO for the exact commit. New predeploy encrypted R2 archive 16:58:20Z checksum/isolated restore PASS. App-only deployment with rollback image `ozzyl-billing:rollback-pre-d0fe4ef-20261106`; running compiled refund/tax guard and cost field present; Cloudflare HTTPS, readiness and public signup 200, anonymous tenant APIs 401, existing 10 invoices and 19 migrations/RLS intact. Postdeploy encrypted R2 archive 17:06:11Z SHA256 `d2a776144270b6c43a0af3d7ab094bef42c03852799443cbf05df673b3e0a44a`, independent restored-copy 16 fingerprints/19 RLS PASS. Media archive restore PASS for 0 active images. Product media storage remains disabled; no hardware or real-merchant financial write UAT. Later main changes (new Finance/UX/category migration 024) remain separately scoped, NOT covered by the deployed `d0fe4ef` image. Detailed proof: [release report 58](58-20261106-SAFETY-PRODUCT-COST-PRODUCTION-RELEASE-BN.md).
