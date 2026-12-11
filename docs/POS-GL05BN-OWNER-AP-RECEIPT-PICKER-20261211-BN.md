# GL-05BN — Owner Supplier AP Receipt Picker, source-linked reconciliation

**Date:** 2026-12-11. **Scope:** Owner's use of existing GL05BJ read-only AP↔GL reconciliation, not financial posting approval.

## Problem solved

Previously an Owner had to manually obtain and paste a 36-character Purchase Receipt UUID to use the Supplier AP ↔ GL reconciliation screen. On a phone and with many purchase receipts, this made the existing source-to-GL accounting checks impractical.

## Shipped UX / implementation

- Owner → Accounting → Inventory Asset → **Supplier AP ↔ GL Reconciliation (Read-only)** now has **Find recent Supplier Receipts** and 20-result bounded page, **Older receipts**, **Newest receipts**.
- Each genuine receipt displays the last 8 receipt-ID characters, received date and **original recorded purchase amount**; Select safely fills the complete UUID. Reconcile AP / GL remains a separate, explicit read-only action. Manual UUID entry remains supported.
- New Owner-authenticated `GET /api/shops/:shopId/accounting/supplier-ap-receipts`, with strict paired `beforeAt` + `beforeId` cursor validation, `ORDER BY created_at DESC, id DESC`, `LIMIT 21`, maximum 20 displayed. Source is only the existing `purchase_receipts` ↔ `purchase_payables` foreign-key linked tables.
- Runs within the existing Owner authentication, tenant-scoped PostgreSQL **REPEATABLE READ READ ONLY** transaction, 5-second statement timeout and rate limit. Returns just receipt ID, UTC timestamp and recorded original amount; no supplier/contact PII, bank-account data, settlement or journal details.
- Front-end enforces UUID, money, timestamp, page length, duplicate receipt and next-cursor integrity. Shop changes clear selected UUID, readback and page data; in-flight fetch is aborted. 390px responsive list with accessible Select buttons.
- When there is no recorded supplier purchase, UI explicitly shows an empty list. This is **not** a zero-balance reconciliation and never means financial statements certified. Bank settlement **NOT VERIFIED**, posting **OFF**.

## Executed local acceptance

| Evidence | Result |
|---|---|
| Production-source TypeScript `npm run typecheck` | PASS |
| Vite Web + esbuild API production build `npm run build` | PASS |
| Fiscal Chromium full suite | **10/10 PASS** (includes receipt picker, 20-item first page, cursor page 2, selected UUID, cross-shop, no posting and mobile width) |
| GL Chart Chromium full suite | **14/14 PASS** |
| PG18 Loss scenario fresh schema and checksum no-op replay | **286/286 PASS** |
| PG18 Gain scenario fresh schema and checksum no-op replay | **286/286 PASS** |
| Authenticated Owner API source readback | PASS |
| Anonymous 401, cross-tenant 403, malformed paired cursor 422 | PASS |
| Existing GL05BJ bank recorded-only gap and refund claim | PASS in both Loss/Gain |
| Existing GL05BM tamper-negative cases | 5/5 PASS in each mode |
| New financial journal posting grants/Production data changes | **None** |

## Production release controls

GL05BN is an **app-only Docker image** layered over verified healthy GL05BK, replacing compiled Web and API assets and preserving SQL300/canonical schema 286. The guarded release script verifies active Production image, exact Compose app.image-only change, prior feature flags, PostgreSQL container identity, 286 migration source checksum, FORCE RLS and denied app financial writer grants, paired backup/restore evidence, Source SHA labels, Owner anonymous 401, environment parity, and source/ledger row-count parity. Automatically rolls back if health/integrity gate fails.

**Financial Go-Live is not implied by the picker.** Actual supplier purchase/payable data, Owner-configured account mapping and policy approval, cryptographically source-linked journals, external bank/payment verification, and controlled posting admission remain separately required.

**Production release status: LIVE VERIFIED (GL05BO).** A separately reviewed controlled runtime-parity app-only cutover deployed the pinned GL05BN image after a successful preflight, rollback rehearsal and independent live checks. See [GL05BO production receipt](POS-GL05BO-CONTROLLED-REBASELINE-LIVE-20261211-BN.md). The historical Compose input/hash issue remains an explicit future-release concern; financial journal posting remains NO_GO.
