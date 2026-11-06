# Ozzyl Billing SaaS — MASTER TRACKING (2026-11-06, Asia/Dhaka)

**Owner goal:** Complete the current lightweight Billing SaaS: Customer Management, simple instant checkout, optional credit/advance, installments, reserved stock, partial/later handover, accurate reports, production QA and safe deployment. Keep Fastify/React/PostgreSQL monolith; no new worker/ledger/microservice.

## Source of truth and concurrent-work rules
- Project: `rahmatullahboss/ozzyl-billing-saas`.
- Frozen **initial** main: `c005ad0`. **Current deployed application code: `5e14863` (verified 2026-11-06; see release 59)**; later GitHub source commits are NOT automatically live and docs-only commits do not require app redeployment.
- Historical development branch: `integration/retail-customer-orders-master-20261106`. Independently reviewed QA branch `qa/order-credit-independent-final-20261106`; production release documented in `52-20261106-CUSTOMER-CREDIT-DELIVERY-PRODUCTION-RELEASE-BN.md`.
- Source candidate for existing order+customer implementation: `feat/customer-management-20261106` at `ff89152`; isolated QA fix candidate `verify/customer-qa-20261106` at `9ea8521`. Do not overwrite their commits or files.
- Existing live runtime baseline at start: Discount+Retail code `0a1361f`, running healthy.
- `main`/remote/live must be checked again before any merge/deploy. Do not touch other agents' worktrees, screenshots, secrets or customer data.
- Live schema contains **021 discounts, 022 Customer Management, 023 Credit/Delivery and 024 invoice-counter FORCE RLS**; versioned migration ledger has **20 entries**. Historical 021 order draft was renumbered to 023 without replacing discount.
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
| P06 | P0 | Legacy instant sale and refund/void, expense, tax OFF, tenant separation | DEPLOYED WITH QA | Prior independent QA 94 PASS / 4 SKIP; new 5e14863 candidate 100 PASS / 4 SKIP; restored production copy 20 FORCE-RLS | Live synthetic finance writes intentionally not run |
| P07 | P1 | F1 versioned migrations/checksum/advisory lock | DEPLOYED · F1 CODE DONE | Live ledger 20; 024 applied 1 / skipped 19; checksum+advisory transaction; restored-copy double migration PASS | Continue operational monitoring |
| P08 | P1 | F2 recovery: DB, role/grants, RLS, media and financial accounting | DB RESTORE VERIFIED · MEDIA PARTIAL | New 5e14863 after-refresh archive 17:40:50Z, 17 unchanged fingerprints, 20 FORCE-RLS, private R2 checksum & restore PASS | Nonempty real media/PITR/RTO pending |
| P09 | P1 | F3/F4 reporting consistency and payment/refund event date | F4 PARTIAL DEPLOYED · F3 PARTIAL | 5e14863 reports issue-date sales, payment-date collection, refund-record date; isolated mixed-date regression PASS | True provider settlement, full cross-date production UAT and F3 concurrency acceptance pending |
| P10 | P2 | F5–F9 remaining safeguards | OPEN | docs/50 | Separate scoped acceptance; no unapproved architecture |
| P11 | P0 | Typecheck, build, PostgreSQL, browser, security & independent QA | INDEPENDENT QA PASS | Exact latest runtime source `5e14863`: 100 backend PASS / 0 FAIL / 4 gated SKIP, 5 UX Chrome PASS, focused category PG PASS, build/ops/local-restore/audit PASS | Real hardware and authenticated merchant UAT pending; 4 SKIP not counted as PASS |
| P12 | P0 | Encrypted production R2 backup, independent restore, migration preflight | PASS | Before 17:23:03Z, after image-refresh 17:40:50Z encrypted R2 DB+media archive; remote SHA MATCH, 17 restored fingerprints, 20 FORCE-RLS, 10 existing invoices | Media nonempty pending |
| P13 | P0 | Non-force main merge, source backup push, controlled production deploy | DONE | New runtime source `5e14863` deployed after migration 024; app-only recreate, PostgreSQL/Tunnel unchanged; prior `d0fe4ef` rollback image preserved | Validate any later runtime commits separately |
| P14 | P0 | Post-deploy ready/public signup/RLS/backups/rollback | PASS WITH LIMITATIONS | New image healthy, local readiness 200, public HTTPS browser-UA 200, anonymous orders 401, after R2 restore and two-tenant RLS PASS; automated curl challenged by Cloudflare | Hardware/merchant browser/media/RTO and disk alerting remaining |
| P15 | P0 | Tracked refund guard + historical receipt print | DEPLOYED + PUBLIC SMOKE PASS | Live `16be70f` in deployed `d0fe4ef` image; both refund/tax guard strings confirmed; PG 98 PASS + 6 tracked Chrome | Paid tracked refunds/returns remain intentionally unsupported |
| P16 | P1 | Product cost in ordinary product entry | DEPLOYED + ISOLATED ROLE QA PASS | Live image `d0fe4ef` includes owner cost entry; dedicated PostgreSQL 1/1 and product Chrome 1/1 | Real Owner/Cashier authenticated production UAT remains |
| P17 | P1 | Comparison with Square, Shopify and Lightspeed | DOCUMENTED | docs/57-20261106-POS-COMPETITOR-UX-GAP-REVIEW-BN.md | Proposals are not implementation |
| P18 | P1 | F4 cash-flow dates and F8 invoice-counter RLS | DEPLOYED · RESTORED QA PASS | sql/024 applied live (20 ledger); counter FORCE-RLS true/true; event-date reports in image e5d3f5; 100 PASS / 4 SKIP / 0 FAIL, 17 restored fingerprint PASS | F4 actual bank reversal not implemented; F8 broader boundary review open |
| P19 | P1 | Customer keyboard lookup, staff UI, due/delivery filters | DEPLOYED · ISOLATED QA PASS | Runtime `5e14863`; 100 PG PASS / 4 SKIP, 5 Chrome UX PASS, public asset HTTP 200 with browser UA | Merchant authenticated browser UAT pending |
| P20 | P1 | Inline category in Product Entry, saved with cost/price/stock | DEPLOYED · ISOLATED QA PASS | Atomic Category+Cost+Price+Stock, same-shop active category only, owner audit; exact runtime `5e14863`, dedicated PG + Chrome PASS | Merchant hardware/Owner UAT pending |
| P21 | P0 | Shared /data capacity release preflight and backup watchdog | SOURCE MERGED · HOST CRON UPDATED | Commit `fcfe07f`: 9/9 ops PASS, current host `/data` 127 GiB/9.23% healthy; only Billing watchdog executable aligned to main; direct host smoke reported backup+storage HEALTHY; no mail sent | Future automatic cron run and real alert-email delivery remain unverified; daily backup runner still in older checkout |
| P22 | P1 | Backup/storage recovery alert retry + date-stable Credit QA | MERGED & PUSHED · HOST SMOKE PASS | Commit `873555e`; ops 11/11, isolated PG 100 PASS/4 gated SKIP, specialized 8/8, build PASS. Cron `ALREADY_ALIGNED`, backup/storage HEALTHY and configured recipient recognized; see [61](61-20261107-WATCHDOG-RECOVERY-RETRY-QA-BN.md) | Future scheduled-run observation and real provider email delivery unverified; no application redeploy required |

## Host capacity / backup monitoring follow-up (2026-11-06)
- `/data` reached full earlier and blocked disposable PostgreSQL QA. Commit `fcfe07f` added read-only `npm run storage:preflight` and independent 20 GiB + 5% disk-capacity alert to the existing two-hourly backup watchdog. Host cron executable is aligned to the new script; existing backup schedule and unrelated cron entries preserved. Host watchdog smoke PASS with email delivery intentionally disabled. No deletion, no backup inhibition, no new runtime/migration. See [60](60-20261106-HOST-CAPACITY-CRON-SAFETY-BN.md).

## New integrated candidate QA (2026-11-06)
- Finance+UX candidate includes additive **024** invoice counter RLS; never modify historical 021–023. Isolated 20-version migration applied then no-op re-run; 22 restored QA tables and 17 forced-RLS entries; 100 PASS / 4 environment-gated SKIP / 0 FAIL.
- Product Entry now saves category/cost/price/initial stock in one atomic request. Cross-shop/archived category denied; existing PATCH preserving category/cost, explicit category clear, owner-only cost and category-change audit tested in dedicated PostgreSQL R01. Five Chrome QA scenarios PASS (Customer/Staff/Due/Print/Refund/Product).
- A full QA run was interrupted by PostgreSQL 53100 **No space left on device** when /data reached 100%; only generated dependencies in an earlier worktree were removed. No database, media object, backup or production data deleted. Following available disk recovery, fresh disposable full QA was run again: **100 PASS, 4 SKIP, 0 FAIL**, with independent local restore PASS. Treat near-full /data as a production capacity/reliability blocker to review separately.
- Historical candidate **local QA alone** did not prove encrypted R2 backup freshness. Subsequent real pre/post R2 backup, restored-copy QA, controlled migration and app-only rollout are documented in [release 59](59-20261106-FINANCE-UX-CATEGORY-PRODUCTION-RELEASE-BN.md); nonempty media and physical UAT remain separate.

## Production release 59 — current state
- **Running compiled source equivalent to `5e14863`**, current image `sha256:3582d01d75d78269c632961e432ab3d045dd6e3404b69b4b96df3d102bfc33b9` (a concurrent app-only rebuild at 17:38Z). Its backend `server.js` SHA and frontend assets match the preserved release image `sha256:e5d3f5c0633e4109d45b72f882af1f94cb7825f57b70d6e980065a78aa550fb0`; app/Postgres Healthy. Later docs/browser tests on `main` are not a separate runtime feature release. See release 59 addendum.
- Encrypted R2 before-deploy DB+media archive **17:23:03Z** PASS, production-copy migration 024 twice PASS, 17 fingerprints preserved, 20 FORCE-RLS tables, app role and two-tenant probe PASS. **Live migration applied 1/skipped 19/ledger 20**; 10 existing invoices unchanged. Post-deploy archive **17:30:22Z** R2 checksum/download/restore PASS; latest **after-refresh archive 17:40:50Z** R2 checksum/DB+media restore and third production-copy rehearsal PASS.
- Public homepage, readiness, config and exact JavaScript asset returned **200 with browser user-agent**. Default automated curl receives Cloudflare managed challenge **403**, which is not an origin outage; real authenticated human-browser UAT not yet certified. Anonymous order API correctly denied with 401.
- Prior app image `sha256:16b64b32d02d2326c377f4c203d90b5f1a7fa1a150cfd26fbfeaca8287ac01e7` is retained as tagged rollback. Database migration 024 must not be destructively rolled back.
- **Disk-capacity warning:** Shared `/data` earlier hit 100% and caused disposable PostgreSQL 53100. Final post-image-refresh check showed about **68 GiB free / 95% used**; storage alerts and safe capacity reduction remain a priority. No shared data, media or backup was deleted for this release.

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
