# GL-05M — COGS Journal & Source Audit Reconciliation (Read-only)

**Date:** 2026-12-05. **Repository:** `rahmatullahboss/ozzyl-billing-saas`. **Task branch:** `task/gl05m-inventory-asset-reconciliation-20261205`. This stage is an **invoice-level read-only reconciliation**, not a certified total Inventory Asset reconciliation, and not automatic posting.

## Implemented
- SQL270 `g17_cogs_journal_reconciliation(shop_id,invoice_id)` returns the original Invoice Issue Journal's identity/effective day/source audit count and the matching stored `SALE_COGS_VERIFIED` Journal details and source audit count. It uses the existing `g17_chart_owner_authorized` signed cookie + shop proof; ordinary `ozzyl_app` receives EXECUTE for **this read-only function only**, with no direct journal/audit table SELECT or journal writer privileges.
- New API GET `/api/shops/:shopId/accounting/cogs-reconciliation/:invoiceId` runs in the existing Owner-only, no-store, tenant-scoped read-only transaction, reusing **GL-05K** original stock/GRN/opening cost proof. No added approval, certification, activation switch or duplicate source engine.
- The response distinguishes blocked original source, unaudited/unposted original Invoice Journal, not-posted COGS, source amount/account/audit mismatch, and **matching posted amount and immutable audit**. The latter explicitly says `originalJournalDigestRecomputed:false` and `inventoryAssetBalanceReconciled:false`; historical source-digest exact replay is not asserted, even if amounts match. No false audited P&L, full balance or refund/return coverage.
- Owner Accounting / Fiscal Settings UI exposes one optional Invoice UUID lookup with mobile 390px rendering. It displays source cost, booked cost, original invoice audit and the warning that the original journal digest was **not** recalculated. No posting button and no merchant write.

## Tests (synthetic, isolated)
- Pure projection 5/5: valid source-cost/amount/audit, no original journal, no COGS journal, source blocked and tampered amount, identity, day, account kind and digest.
- Native PostgreSQL18 exact SQL270 1/1: signed Owner proof and tenant isolation, app EXECUTE vs denied direct table SELECT, missing audit, recovered audit, altered source audit and foreign shop refusal.
- Exact GL252–270 full synthetic PostgreSQL and migration-manifest suite total **12/12 PASS**.
- Mobile Chromium Fiscal/Owner suite **6/6 PASS**, including 390px shop isolation, limited claim and no HTTP POST.
- TypeScript **PASS**, Vite/Capacitor sync/preflight and Android offline Gradle debug **v38 PASS**, APK SHA256 `56cf60286312ac4af77a28d5bed6e54bd26c36924acc1ade6465dc296ccf08f0`. Android physical install, scanner/printer and signed distribution **not** claimed.

## Limitations and next tasks

**GL05M does not close the account-level Inventory Asset/physical stock valuation difference.** It cannot promote “source proof present” to “financial source booked” or infer unrecorded opening balances. Source digest byte-for-byte recomputation would require a separate read-only source digest checker matching GL269's database canonicalization. Source-side return/partial return, exchange, cost reversal, historical valuation continuity and normal transaction-time exactly-once app posting remain open.

All eligibility and accounting configuration remain Owner settings-driven; no external administrative review gate is added.
