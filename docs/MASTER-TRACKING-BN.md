# Ozzyl Billing SaaS — MASTER TRACKING (2026-11-06, Asia/Dhaka)

**Owner goal:** Complete the current lightweight Billing SaaS: Customer Management, simple instant checkout, optional credit/advance, installments, reserved stock, partial/later handover, accurate reports, production QA and safe deployment. Keep Fastify/React/PostgreSQL monolith; no new worker/ledger/microservice.

## Source of truth and concurrent-work rules
- Project: `rahmatullahboss/ozzyl-billing-saas`.
- Frozen **initial** main: `c005ad0` (Customer Management merged locally and into origin/main, but production status needs fresh verification).
- This task branch: `integration/retail-customer-orders-master-20261106`, isolated worktree: `/data/pos/ozzyl-billing-master-20261106`.
- Source candidate for existing order+customer implementation: `feat/customer-management-20261106` at `ff89152`; isolated QA fix candidate `verify/customer-qa-20261106` at `9ea8521`. Do not overwrite their commits or files.
- Existing live runtime baseline at start: Discount+Retail code `0a1361f`, running healthy.
- `main`/remote/live must be checked again before any merge/deploy. Do not touch other agents' worktrees, screenshots, secrets or customer data.
- Migration `021_invoice_discount.sql` is **already live**; `022_customer_management.sql` is in latest main; order delivery's old `021_order_delivery_credit.sql` must be **renumbered to 023**, not replace discount.
- QA source state is NOT a production-deployment assertion. Preserve status for every item individually.

## Live task ledger

| ID | Priority | Work | State | Source/evidence | Blocker/next action |
|---|---|---|---|---|---|
| P00 | P0 | Freeze base / isolated worktree / task tracking | DONE (LOCAL) | main `c005ad0`, new worktree and this file | Keep evidence log up to date |
| P01 | P0 | Customer directory / required mobile / optional address / existing invoice identity | IN MAIN, NOT VERIFIED LIVE | commit `0142a34` and Customer migration 022 | Integrated QA + migration/production rollout |
| P02 | P0 | Optional credit: 0/partial/full payment, due collection | INTEGRATED LOCALLY | 023 migration; `tests/order-delivery-api.test.ts`, actual PostgreSQL PASS | Independent QA and production-copy preflight |
| P03 | P0 | Reservation and later/partial physical handovers | INTEGRATED LOCALLY | Real PostgreSQL concurrency/2+3 handover/legacy stock tests PASS | Full release regression and deployment gate |
| P04 | P0 | Customer/order invoice receipts, owner reports, cashier restrictions, print Settings parity | VERIFIED LOCALLY | 5/5 targeted E2E; full 44/44 browser PASS; saved A5, cashier 403 | Production smoke/independent review |
| P05 | P0 | Advanced checkout discount compatibility & print-only design selector | IMPLEMENTED & PG TESTED | Fixed/percent 50000/62500 poisha snapshot; over-discount 422; Settings-saved paper; browser 5/5 | Independent QA and production smoke |
| P06 | P0 | Legacy instant sale and refund/void, expense, tax OFF, tenant separation | LOCAL QA PASS | 97 tests: 85 PASS / 12 environment SKIP / 0 FAIL; full 44 Chrome PASS; role/RLS preflight PASS | Independent final review / live smoke |
| P07 | P1 | F1 versioned migrations/checksum/advisory lock | DONE IN RC, PROD-COPY PASS | `schema_migrations` SHA-256, transactional advisory lock, legacy baseline guard, corrupted checksum fail-close, double-run PASS on disposable production copy | Release only after independent sign-off |
| P08 | P1 | F2 recovery: DB, role/grants, RLS, media and financial accounting | DB+EMPTY-MEDIA RESTORE PASS | 2026-11-06T14:29:46Z backup; R2 digest MATCH; 13 source fingerprints, 19 FORCE-RLS, app least privilege, two-tenant probe, expense balance; active media 0 objects/0 references; synthetic 1-file R2 restore PASS | Nonempty real media restore awaits actual uploads; PITR/operational RTO not certified |
| P09 | P1 | F3/F4 reporting consistency and payment/refund event date | PARTIAL FIX (LOCAL) | Report mixed-date test PASS; byPayment real collection dates; read snapshot RR | Distinct dated refund outflows, full F4 acceptance pending |
| P10 | P2 | F5–F9 remaining safeguards | OPEN | docs/50 | Separate scoped acceptance; no unapproved architecture |
| P11 | P0 | Typecheck, build, PostgreSQL, browser, security & independent QA | CODE QA PASS; INDEPENDENT REVIEW PENDING | Typecheck/build PASS; PostgreSQL/API **86 PASS, 12 environment SKIP, 0 FAIL**; **R02/R06/R09 specialized 8/8 PASS 0 SKIP**; **44/44 Chrome** (15 batches); 4/4 ops; audit 0 vulnerabilities; local restore 39 metrics PASS | R10/R11 exact-candidate review and physical hardware UAT |
| P12 | P0 | Encrypted production R2 backup, independent restore, migration preflight | PASS FOR DB + ZERO-MEDIA SNAPSHOT | New archive 2026-11-06T14:29:46.173Z; R2 SHA256 `2ff5486865bab2b48b3a218248ec088ad120de5ea1c2e4d96f64dc476d8d24ab`; independent restore migration twice PASS; 10 original invoices intact; media 0 objects/0 references; synthetic image restore PASS | Final release review + live upgrade scheduling |
| P13 | P0 | Non-force main merge, source backup push, controlled production deploy | RELEASE HOLD (NOT EXECUTED) | Current integration candidate HEAD: see `git log` (safety commit `d127aba` plus specialized QA); live DB unchanged. Earlier independent R10 `1314879` and R11 `9b559eb` reviewed DIFFERENT source snapshots | Obtain final separate R11 approval on exact new SHA; retain prior image and hardware UAT before actual deployment |
| P14 | P0 | Post-deploy ready/public signup/RLS/backups/rollback | BLOCKED | must follow deploy | Verify against exact deployed image |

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
- 2026-11-06: Migration 023 has not been applied to production. Full release, independent reviewer and real hardware remain pending.
- 2026-11-06: **44/44 Chrome E2E PASS** in 15 isolated-rate-limit batches (Billing, Customer, Discount, Expense, Retail Refund, tax OFF, Identity, Print, Stock, Subscription, Order/Due/Delivery). This is a combined, local candidate QA result.
- 2026-11-06: F1 migration ledger/advisory lock/checksum migrated **19/19**; corrupted checksum intentionally rejected; competing migrators serialize; 97 tests **85 PASS, 0 FAIL, 12 environment-gated SKIP**; Build, ops 4/4 and npm production audit 0 high vulnerabilities.
- 2026-11-06T14:29:46Z: Fresh **real production DB encrypted archive** generated and uploaded R2 with downloaded checksum MATCH; live media backup reports 0 active references/0 files, R2 encrypted restore PASS for empty snapshot. An independent synthetic single WebP R2 media restore PASS (80 bytes); production media file recovery awaits a nonempty archive.
- 2026-11-06: Latest archive SHA-256 **2ff5486865bab2b48b3a218248ec088ad120de5ea1c2e4d96f64dc476d8d24ab**, 157646 encrypted bytes; disposable production-copy restored with **10 original invoices**, 13 before/after fingerprints unchanged after two migration runs, 19 FORCE-RLS tables, least-privilege app role, two-tenant probe and expense balance PASS. No live DB mutation.
- 2026-11-06: Local `npm run restore:qa` PASS with 39 metrics; its `offsiteBackup=false` refers to the local drill, distinct from the separately verified production R2 backup above.
- 2026-11-06: Dedicated `npm run qa:retail:specialized` PASS: R02 private media **4/4**, R06 audit **3/3**, R09 QA-only tax **1/1**, all on isolated PostgreSQL with **0 SKIP**; no real retail data touched.
- 2026-11-06: Migration history additionally rejects non-prefix gaps; generic suite now **98 total: 86 PASS, 12 environment-gated SKIP, 0 FAIL**; current fresh production-copy rehearsal repeated and PASS.
- 2026-11-06: Earlier separate R10 review at `1314879` and R11 production NO-GO at `9b559eb` are not transferable to a newer RC. They were read; neither constitutes current-SHA production authorization.
- RELEASE HOLD: no source main merge, no production deployment/restart, no production migration 023 until independent exact-SHA review. Do not report the 12 intentionally skipped gated tests as passing.
