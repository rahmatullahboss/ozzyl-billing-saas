# Ozzyl Billing — Safety + Product Cost Production Release

**Date:** 2026-11-06 (Asia/Dhaka)
**Source / runtime code:** `d0fe4efd408c6bb2b687f137fa5be604658bbca6`
**Base live image:** `347a69a` (previous Customer + Credit/Delivery release)
**Change commits:** `16be70f` tracked-order refund/tax/receipt guard; `d0fe4ef` owner Product Cost entry.
**Production:** `https://billing.ozzyl.com`, existing Fastify + PostgreSQL 18 + Cloudflare Tunnel. No D1/Hono/worker/new ledger.

## Verified changes

- The normal Retail full-refund endpoint refuses **all tracked credit/delivery invoices** with `409 TRACKED_ORDER_REFUND_NOT_SUPPORTED`, including fully paid but not delivered orders. It cannot strand their reservations through ordinary SALE-only reversal. Its receipt response hides the Retail refund button. Existing ordinary sale refunds remain operational.
- Tax-policy-enabled tracked order creation fails closed with `409 TRACKED_ORDER_TAX_UNSUPPORTED`; it never silently creates an untaxed credit memo. Ordinary tax QA behavior is independent. **Dedicated tracked refunds/returns and tax-on tracked memos are not implemented.**
- Voided zero-paid orders appear as history with due zero and do not appear in active due/delivery filters. Old payment receipts and handover challans show amounts/quantities **at that event**, not later totals; unknown event IDs do not print invented receipts.
- Owner can enter/update the product cost at product entry. Tenant-scoped owner edit, cashier cost-field privacy, audit and backwards-compatible PATCH were verified locally. No extra SQL migration.

## Exact source QA

- Fresh disposable PostgreSQL/API/unit: **98 PASS, 0 FAIL, 4 optional environment SKIP**. Migration double-run and isolated local DB restore PASS.
- Orders/Customer Chrome: **6/6 PASS**, including historical installment reprint, deferred/partial delivery, 320/390px, role limits and A5 preference.
- General Retail/POS/Expense/Discount/Invoice Studio/BLE Chrome: **17/17 PASS across bounded separate batches**. The combined 120s runner timed out after 10+3 successes and three of four in the final batch; the complete final Invoice Studio file ran separately and **2/2 PASS**. No unexecuted test was counted.
- Product entry/cost-focused native PG **1/1 PASS**, product/print Chrome **1/1 PASS**.
- R02 private media, R06 audit and R09 QA-only tax specialized suites **8/8 PASS**, zero skip.
- `npm run build`, `npm run typecheck`, ops tests **4/4 PASS**, and `npm audit --omit=dev --audit-level=high` **0 vulnerabilities**. Main JS approx. 615kB emits an optimization warning.
- Separate read-only Codex R11 **HOTFIX+PRODUCT GO** for the narrow `347a69a..d0fe4ef` diff, no newly identified P0/P1. The reviewer accepted the reported QA evidence and did not rerun full tests or certify hardware/full product maturity.

## Production rollout and rollback

1. Read-only live preflight: `/api/ready` and public-config returned HTTP 200, 15-day signup enabled. Production schema already had all **19 migration versions**, including `022_customer_management.sql` and `023_order_delivery_credit.sql`; existing tracked-order count 0.
2. **Fresh before-deploy encrypted production DB R2 backup:** `ozzyl-billing-2026-11-06T16-58-20.916Z-5e48594d.pgc.gcm`, remote SHA verified; restored-production-copy migrations twice, **16 financial baseline fingerprints unchanged, 19 forced-RLS tables, app least privilege and two-tenant isolation PASS**. No live SQL migration. Private media offsite backup likewise passed, currently zero objects/references.
3. Tagged prior image `ozzyl-billing:rollback-pre-d0fe4ef-20261106` = `sha256:9aaf0a5fc2b386785debdb90fe30f9572ecd9f0314565d2bcb68468e2ef47a96`.
4. Built from **committed clean application source** in isolated worktree; tag `ozzyl-billing:release-d0fe4ef-20261106`. Explicit Docker build context excludes untracked `node_modules`, test artifacts, docs and local secrets. New image ID `sha256:16b64b32d02d2326c377f4c203d90b5f1a7fa1a150cfd26fbfeaca8287ac01e7`.
5. Retagged new image as `ozzyl-billing:public`, then performed **app-only** `docker compose --env-file .env.production -f compose.yml up -d --no-deps --no-build --force-recreate app`. PostgreSQL and Tunnel containers were not recreated. No new migration or financial data edit.
6. **Live post-deploy:** app and PostgreSQL containers Healthy, tunnel running. Compiled running API has `TRACKED_ORDER_REFUND_NOT_SUPPORTED`, `TRACKED_ORDER_TAX_UNSUPPORTED` and `cost_price_minor`. Local `/api/ready`, homepage, signup and public-config HTTP 200; anonymous Customer/Orders API HTTP 401. Public **Cloudflare HTTPS** homepage, readiness, public-config all HTTP 200.
7. Read-only DB invariants after rollout: **10 invoices, 0 tracked orders, 19 migrations, 19 forced-RLS tables, 0 customers, 0 media rows**.
8. **Fresh after-deploy encrypted R2 DB archive:** `ozzyl-billing-2026-11-06T17-06-11.609Z-14c95a41.pgc.gcm`, downloaded SHA-256 `d2a776144270b6c43a0af3d7ab094bef42c03852799443cbf05df673b3e0a44a`; isolated restored-copy migration twice, 16 baseline metrics unchanged, 19 RLS, least-privilege and two-tenant checks PASS.
9. **After-deploy private media R2 archive:** encrypted SHA-256 `049aa8a6a3763f073220547f411ea6ce59cd2eda338f58880a2ba9764be43f01`, remote checksum MATCH, isolated restore PASS and metadata reconciled (**0 files/0 references**).

## Limitations and operational follow-up

- **Current product media storage is explicitly OFF in the running app**, with no `OZZYL_MEDIA_DIR` or persistent media mount. Thus real product-image upload/durability is **not live-certified**. Do not quietly enable image uploads until persistent bind mount and nonempty real media backup/restore are proven.
- Physical 58/80mm printer, cutter, paper margins, Bengali font and real Bluetooth hardware still need shop UAT; browser/BLE mock PASS is not hardware certification.
- Authenticated real-tenant Owner/Cashier expense, cost edit, due collection and refund write smoke was intentionally **not** performed against real live funds. Local isolated QA covered those paths; production check verified public/unauthenticated boundaries and exact image guards.
- Dedicated paid tracked-order returns/refunds, tax-on tracked memo, historic refund-date cash-flow reconciliation, F5–F9, PITR/RTO, backup failure notifications and production latency remain separate unclosed work.
- Source release is now live, but no false claim of real media object recovery, end-to-end merchant acceptance or zero data loss. **No database rollback/destructive migrations** were needed; the previous app image is preserved for controlled app-only rollback.

**Verdict:** This narrow safety + Product Cost application release is **DEPLOYED AND VERIFIED** with the limitations above. Prior baseline release remains documented in report 52. Any later GitHub `main` commits (for example new Category/staff/finance enhancements) require their own build, review and rollout; this report does not claim those features are live.
