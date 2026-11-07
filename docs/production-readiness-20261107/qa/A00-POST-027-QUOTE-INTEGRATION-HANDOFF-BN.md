# Agent 00 — Migration 027 + verified partial-return preview integration handoff

**Date:** 2026-11-07 (Asia/Dhaka)  
**Code SHA under test:** `8441c6e922d8d9ee9d4762f72a408b88f694f133`  
**Branch / dedicated worktree:** `integration/lean-golive-a00-20261107-v2`; `/data/pos/ozzyl-billing-golive-a00-int-20261107`  
**GitHub main is NOT updated by this batch. Production app/financial DB are NOT modified.**  
**Current verdict:** **LOCAL INTEGRATION PASS; full production NO-GO pending independent final-SHA Finance/Security/Chrome and live/hardware gates**.

## Source integration completed

This branch includes earlier A00 reviewed A01 terminal return, A02 ordinary refund guard, A06 dated event/Customer History reconciliation and A07 security tests, then the following additional agent commits cherry-picked in order without conflict:

- A01 `ebcc45dbfba4892986f41482e9d85f34f980469f`: append-only item/quantity `PARTIAL_ITEMS` and migration `027` after `025`/`026`.
- A02 `b782a0048d782e5bf6f3a944965ac15dc3491d2f`: inspected terminal `FULL_RETURN` UI.
- A02 `1cc224d`: item-wise quantity UI with explicit physical receipt/damage and verified-quote gate.
- A06 `c81a8765f843fb9e77adb7c965e36b1ea68733fa`, `5f828cc`, `5b098a4`, `251ea66`: all-status Customer History, repeated partial refunds/credits, correct issue/event-date Sales CSV, all receipts, print QA.
- A05 `02c0629`: independently verified 025–027 restored-production-copy inventory verifier and operations evidence.

A00 then implemented the previously missing **POST `/api/shops/:shopId/orders/:invoiceId/returns/preview`** in `src/order-partial-return-preview.ts`, schema + route. It uses a **read-only REPEATABLE READ shop-scoped PostgreSQL transaction**, owner/subscription recheck and a server-derived discounted line/quantity credit and cash/due/stock-effects quote. It performs **zero** INSERT, UPDATE, DELETE, audit or idempotency writes and returns `cache-control: private, no-store`. The posting endpoint independently recalculates amounts under locks and refuses stale version/overrefund, so the preview never grants authorization to commit. The A02 UI only enables post after a verified matching quote and fresh memo check.

## Independently executed Agent00 verification in integration worktree

| Exact command | Result |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm run build` | PASS; existing 500kB JS chunk warning; `PartialReturnDialog` separately lazy-loaded ~15.96kB |
| `A01_FULL_SUITE=1 npx tsx scripts/verify-a01-refund-qa.ts` | **148 PASS / 0 FAIL / 4 SKIP**, native disposable PostgreSQL, migrations 23/23 fresh and zero on replay |
| `npx tsx scripts/verify-a06-report-qa.ts` | **148 PASS / 0 FAIL / 4 SKIP**, independent A06 reconciliation runner, disposable localhost PostgreSQL |
| `node --import tsx --test browser-tests/refund-api.unit.ts` | **13 PASS / 0 FAIL** |
| `npx playwright test --config=browser-tests/refund-playwright.config.ts` | **21 PASS / 0 FAIL** native Chrome UI fixtures (not full real-backend physical return UAT) |
| `OZZYL_RETAIL_BROWSER_QA=tracked npx tsx scripts/verify-retail-qa.ts` | **148 PASS / 0 FAIL / 4 SKIP** backend; 6/6 native Chrome tracked checkout/delivery/customer/role cases, local Fastify + PostgreSQL |
| `npm run test:ops` | **18 PASS / 0 FAIL** |
| `BILLING_BACKUP_DIR=../ozzyl-billing-live-20261106/backups/production node --env-file=../ozzyl-billing-live-20261106/.env.production scripts/a05-verify-production-copy-025027.mjs ../ozzyl-billing-live-20261106/backups/production/ozzyl-billing-2026-11-07T03-25-01.323Z-5f777b09.pgc.gcm` | **PASS** at code SHA `8441c6e`, isolated restore/025–027 apply+replay; 30/30 inventory, 24/24 FORCE RLS, 33 historical row fingerprints, 17 finance fingerprints unchanged, 7 clean checks, 11 historical invoices retained, synthetic two-tenant visibility. Production DB mutated=false. |

The new `tests/a00-partial-return-preview.test.ts` covers a real owner/cashier/two-shop Fastify+PostgreSQL scenario: discounted original 47,500 poisha, first one-unit undelivered quote 9,500 poisha credit / 18,000 due / 1 reserved piece release, then inspected restock quote 9,500 credit + 5,000 manual refund / 13,500 due / 1 physical restock. It verifies *no* extra return/refund/audit/idempotency/stock writes from preview; malformed/overrefund/foreign shop/cashier/revoked Owner fail closed, and the quoted amounts match committed results. A02 native adapter `tests/agent02-refund-client-pg.test.ts` now verifies a real server quote instead of expecting the earlier intentional 404.

## Mandatory remaining release gates

1. **A03** independent financial/concurrency/adversarial signoff **on the new frozen integration SHA**, including multi-event invoice CSV/event dates, eventual return, exact money, receipt/Customer History, locked owner revocation, replay and unknown-commit.
2. **A04** actual local API + PostgreSQL + native Chrome E2E **on this SHA**, especially complete multi-step `PARTIAL_ITEMS` from owner UI (not just fixture Chrome), followed by financial and stock assertions; two shops/Owner/Cashier/320-390px.
3. **A07** independent cross-tenant/FORCE-RLS/append-only security retest **on this SHA and migration 027**.
4. **A05 operational**: scheduled encrypted production R2 backup/isolated restored-copy 025–027 preflight passed with **30 inventory and 24 FORCE RLS**; however real approved isolated production-shop authenticated UAT, actual POS58/POS80/cutter/scanner/A4/A5 and nonempty live media recovery are **BLOCKED**. True rollback after new 027 financial events and incident-alert inbox delivery not certified. At last A05 measurement, shared disk free ~6.21% above a 5% minimum; monitor without deleting unrelated data.
5. Full ERP or automatic bank/mobile provider reversal **not** in scope. Recorded manual refund is not proof of external payout.

**Do not merge main, push or deploy before all mandatory GO gates have been independently reviewed and human/device blockers dispositioned.** Final review agents should start with this exact code SHA and explicitly fail/reject new bugs rather than reporting older tests as final acceptance.
