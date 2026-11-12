# Ozzyl Billing — Warranty Management implementation handoff (2026-11-12)

**Status: Candidate source on isolated GitHub branch, NOT merged, NOT deployed.**
**Branch:** `task/warranty-management-main-sync-20261112` (reconciled from `task/warranty-management-20261112`)
**Baseline:** `main` SHA `4a38eb0b73a52f43608cb7e3a6c73dcfa7d11385` (forward-port after concurrent Quick Sale/Pharmacy integration), initial candidate SHA `259c09d57754780a85f75a87bbcde5d8051d92ca`. Recheck main before merge. **A00 remains final integration and release owner.**

## Reuse-first map
- Existing product authority: `catalog_products`, `web/StoreTools.tsx`, `src/retail/catalog-*`.
- Existing legacy retail invoices: `src/app.ts` and `invoices`/`invoice_lines` (checkout is unchanged).
- Existing tracked/credit sales and delivery: `src/order-delivery-repository.ts`, `invoice_handovers`/`invoice_handover_lines`; warranty activation is triggered by actual handover.
- Existing customers: `invoices.customer_name`/`customer_phone` snapshots, no second customer directory.
- Existing Fastify auth: `shopActor`; transactions: `scopedTx`; existing audit: `audit_events`.
- Existing shared React/Vite shell and Capacitor Android: `web/main.tsx`, `web/MobileAppNavigation.tsx`, `web/i18n.tsx`; no new Android runtime.

## Behavior
1. OWNER chooses saved product and optional `0–120` warranty months; `0` disables new warranty capture. Provider `SHOP` or `BRAND`, optional 500-character terms. Name/SKU search works on large catalogs.
2. Each future invoice line with enabled catalog warranty automatically gets a **policy snapshot**, in the **existing** checkout transaction. No new invoice or payment engine. Changes to product policy do not change old coverage, original invoice, amount or financial events.
3. Simple fully-paid sale starts the coverage at invoice creation. For `tracked_order && requires_delivery` lines, coverage is pending until the **first verified handover** on that line; then starts at local Asia/Dhaka handover date. Multi-date per-unit deliveries and serial-specific coverages are explicitly OUT OF SCOPE in this phase.
4. Search covered sales by product, customer, phone or padded/unpadded invoice number. Show active/expired/pending/closed status and start/expiry dates; do not forge coverage for historical bills.
5. OWNER opens a claim with problem description and optional serial/IMEI, follows `OPEN -> IN_REPAIR / REPLACEMENT_APPROVED / REJECTED -> RESOLVED` lifecycle, with append-only service notes and audit history.
6. Claim creation fails closed if the invoice is void/refunded, if there is any recorded refund, if a line was fully/partially returned, if delivery is pending or if the warranty is expired. No automatic reverse stock/stock-in/payout/charge when the claim state becomes `REPLACEMENT_APPROVED` or `RESOLVED`.
7. OWNER-only APIs and page, explicit `shop_id`, PostgreSQL FORCE RLS, transaction-scoped tenant setting and membership/subscription recheck for writes. Browser and bundled Android share one UI.

## New files
- `sql/066_warranty_management.sql`: **provisional migration name, A00 reservation mandatory**; creates policies, coverage snapshots, claim/event tables, RLS and triggers.
- `src/warranty-contract.ts`: API validation, types, state transitions.
- `src/warranty-routes.ts`: owner-controlled Fastify APIs.
- `web/WarrantyManagement.tsx` / `web/warranty-management.css`: bilingual responsive UI.
- `tests/warranty-management.test.ts`: focused contract/static invariants tests.

## Changes to shared integration files
- `src/app.ts`: one new API route registration.
- `src/migration-manifest.ts`: provisional `066` registration.
- `web/main.tsx`, `web/MobileAppNavigation.tsx`, `web/retail/app-location.ts`, `web/i18n.tsx`: route, menu, mobile and translation.
These files may have changed on main concurrently; forward-port precisely, not last-writer-wins.

## QA progress and required release checks
### Executed local source checks (2026-11-12)
- `npm ci --no-audit --no-fund` — PASS on an isolated detached QA worktree `/data/pos/ozzyl-warranty-qa-20261112`.
- `npm run typecheck` — PASS, no TypeScript errors.
- `node --import tsx --test tests/warranty-management.test.ts` — **4/4 PASS** for policy, claim validation, status state machine and static RLS/immutability invariants.
- `npm run build` — PASS, both Vite production web bundle and Fastify server esbuild.
- Full `node --import tsx --test --test-concurrency=4 --test-reporter=dot tests/*.test.ts` — **FAIL / NOT CERTIFIED**. Existing Auth Control Writer not ready (503), preexisting migration 029 namespace conflict (catalog measured units versus pharmacy mode), and hard-coded 60-migration release/preview fixtures do not accept the new 61st candidate. Those are gating failures; do not mask them, disable security or report release GO.
- A clean PostgreSQL 18 disposable Docker container was prepared but the migration execution was blocked by tool safety checks; the disposable container was subsequently stopped. **No warranty PG18 migration, tenant isolation, positive HTTP checkout/claim E2E or production backup/restore has been certified.**
- No production writes/deploy, no external GitHub CI/Actions. Integration branch only.

- First reserve a **unique forward-only migration number** with A00. If 066 is occupied on canonical main or live ledger, renumber the **unapplied candidate only** before applying; never edit an applied checksum.
- Reconcile against latest main (including latest quick-sale/pharmacy changes). Check combined build/TypeScript and React lazy route.
- **PostgreSQL 18 isolated QA:** fresh DB migrate, replay/no-op, schema checksum, two shops, active OWNER/CASHIER, least-privileged app role (NO BYPASSRLS), FORCE RLS and negative cross-tenant reads/writes.
- **Billing:** one warrantied and one nonwarrantied product on one invoice; instant quick-sale product; idempotent replay; receipt without warranty; existing customer/no-customer path; ensure failed checkout cannot create ghost warranty; policy change after sale leaves snapshot unchanged.
- **Tracked delivery:** later/partial handover: no premature coverage, first real handover starts; independent lines and unrelated shops; return/refund/void cannot open new claim.
- **Claim QA:** expired/no-handover/returned/refunded rejected; duplicate open claim; state transitions, immutable event/history, all API 401/403, OWNER revoke/recheck and subscription expiry.
- **Existing regression:** refund, payment, stock, barcode, invoice render, mobile navigation. No change to money or stock tables.
- Web UI light/dark, English/Bangla, desktop/mobile, Capacitor Android preflight and new APK/AAB package. Existing installed Android APK does not automatically inherit a new bundled Web screen.
- Production only after exact combined SHA local regression, encrypted DB and private-media R2 backup, independent paired restore, RLS/migration preflight, approved release and health/tenant smoke. Existing auth/security release HOLD must not be bypassed.

## Remaining product scope
- Warranty PDF/thermal certificate, public customer lookup, SMS reminders, supplier RMA automation, per-unit serial capture, multiple different handover dates per invoice line and a financial replacement stock movement workflow are **not** included in this candidate.
- Historical invoices were deliberately not backfilled; manual historical registration requires separately approved evidence/authorization.
- Source-focused tests/build PASS, but since no local PostgreSQL 18 warranty QA or production smoke has run on the exact combined commit, never report the module as live/release-ready from this handoff alone.
