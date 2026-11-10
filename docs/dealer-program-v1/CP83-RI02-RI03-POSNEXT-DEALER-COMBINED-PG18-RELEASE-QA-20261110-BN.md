# CP83 — POSNEXT + RI02/RI03 + Dealer: Combined Integration and Release QA

**Date:** 10 November 2026, Asia/Dhaka  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Integration branch:** `integration/cp83-ri02-ri03-dealer-posnext-20261110`  
**Exact fully tested code SHA (before report commit):** `4fe17a092db8cc6f75a392113970ecabf25ded97`  
**Latest `main` incorporated:** `ab48c70954a58d86dd343c2db97991a5598e2b59` (Walk-in owner settings and billing/UX adjustments).  
**RI02/RI03 reviewed A00 source:** `integration/a00-ri02-ri03-main-sync-20261110` @ `ec30244a69794fbedfccc373ecf3734fb3487159`.  
**Release call:** **DEVELOPMENT INTEGRATION QA PASS; MAIN MERGE / LIVE MIGRATION / PRODUCTION DEPLOY = NO-GO.**

## Actual integration

- Start from CP82 POSNEXT-based, default-OFF Dealer branch with 49-migration combined canonical candidate. Copy **only** 12 A00-reviewed RI02/RI03 application/contract/UI modules and their relevant isolated tests. Each module checked SHA-256 byte-identical against reviewed A00 branch; no overwriting of retail money, barcode, supplier, return, cash drawer or original POSNEXT SQL.
- `src/app.ts`: register `registerCustomerIntelligenceRoutes(app)` and `registerProductIntelligenceRoutes(app)` inside real Fastify app, alongside existing retail and default-OFF Dealer routes.
- `web/main.tsx`: lazy Owner Product Intelligence on the existing Catalog screen and on-product-save refresh; **preserve the existing queued rapid HID scan** rather than taking an old RI branch's one-scan scanner implementation.
- `web/CustomerManagement.tsx`: Owner-only Customer Intelligence panel with revision refresh; Cashier receives no private spending panel.
- Latest `main` Walk-in change merged **without conflict and without dropping** CP82 Dealer routing, session-scoped portal, Product Intelligence panel or browser listener. Owner Walk-in setting now lives in Account Settings; Billing Workspace retains only selection. The new physical Walk-in end-to-end test that needs a registered Shop, local database and Mailpit was **not** run as part of this isolated branch certification.

## Source and migration integrity preflight (exact SHA)

The explicit local-only `scripts/cp83-release-preflight-local.mjs` ran at `4fe17a0...`: **CP83_SOURCE_PREFLIGHT_PASS**.

- Refetched authoritative `main` `ab48c709...` is an ancestor of integration branch. SQL `001–039`: **35** immutable POSNEXT historical files, SHA-256 parity; combined `001–053`: **49 actual files** (35 POSNEXT + 14 byte-preserved Dealer migrations `040–053`).
- All 12 RI02/RI03 reviewed module bytes match original A00 source exactly.
- Existing isolated Dealer `032–045` ledger is intentionally NOT auto-remapped: **14 numeric/filename collisions** detected and blocked fail-closed.
- Fetched unfinished RI05 COGS / RI07 Consent feature branches contained **no competing `040–053` SQL migration files** at inspection time; that is not a promise that new migration IDs will remain available when agents finish.
- Ten critical source guards PASS: Dealer routes literal default-OFF; RI02/RI03 authenticated registrations; both Owner UI placements; rapid queued barcode listener; unpublished public application/legal/contact; external provider `NOT_CONFIGURED`.
- This preflight does **not** query production ledger, bank/PSP or public customer data, and does not authorize any deploy.

## Real PostgreSQL 18 + Fastify, fully isolated

At exact SHA `4fe17a0...`, `scripts/cp83-combined-release-pg18-qa.mjs` finished **CP83_COMBINED_PG18_STAGED_PASS**:
- **16/16 named PostgreSQL restore/migration/RLS/role checks PASS**. POSNEXT ledger `039` (35 historical) → 14 new Dealer migrations and 49 replay skip; independent 27-applied `031` history → 22 migrations, 49 final; pg_dump/pg_restore hash + schema, RLS policy/trigger/grant parity, verified app role restrictions and real POS stock API E2E.
- **7/7 real authenticated Fastify Dealer checks PASS** within that QA, including disabled production default, Admin 401/403, two Dealer membership isolation, forged selector denial, Admin/membership/session revocation and zero money/commission writes.
- **8/8 RI02/RI03 real Fastify + PG18 checks PASS**: anonymous 401, Cashier/cross-Shop 403, separate synthetic stock/product and adjusted posted-invoice/customer totals for two Shops, invalid filters blocked, live Owner revocation, no returns/Dealer command/finance writes. Read-only scoped RLS under PostgreSQL app role.
- The PostgreSQL Docker container used random credentials and ephemeral loopback port, had no .env/production access, was **removed** at completion.
- Tests use synthetic records only. Fresh isolated PostgreSQL QA is **not** an encrypted **actual production backup restore**, and this runner has not certified R2/private-media restoration.

## Exact-SHA regression matrix

| Group | Observed result |
|---|---|
| Dealer CP contracts, CP80 migration, CP82 portal, RI02/RI03, barcode/labels/manifest native | **156/156 PASS**, 0 FAIL/SKIP |
| POS finance, money, supplier return and stock calculation pure tests | **100/100 PASS**, 0 FAIL/SKIP |
| Dealer Admin Chrome synthetic security, finance panels and session isolation | **31/31 PASS** |
| CP82 original synthetic public/portal Chrome | **7/7 PASS** |
| CP82 *built POSNEXT React* public/portal Chrome | **6/6 PASS** |
| CP83 *built POSNEXT React* Owner/Cashier Intelligence Chrome | **4/4 PASS** |
| RI02 Product Intelligence 30/60/90 and 390px Chrome harness | **1/1 PASS** |
| **Total browser** | **49/49 PASS** |
| `npm run typecheck`, Vite frontend + bundled Fastify API | **PASS** (existing nonfatal Rollup annotation/size warnings) |
| Source release preflight | **PASS**, historical SQL parity, RI modules byte parity, latest-main ancestor |
| Current main synced in this branch | `ab48c70954a58d86dd343c2db97991a5598e2b59` |
| Main merge / production deploy / production SQL | **NOT PERFORMED** |

The CP83 browser tests intercept API with local synthetic responses and assert **real built React** Owner/Cashier route rendering, not actual Shop billing/physical hardware. True Fastify/PG18 security is tested separately above.

## Unresolved blocking gates / CP84 priorities

1. RI05 core COGS and RI07 Customer Marketing Consent are separate implementation-agent branches, **not** part of CP83. A00 must independently review each, reconcile migration naming **before** assigning new `040+` versions, rebase only safe additive files, run PostgreSQL 18 tenant/ledger/consent checks, and integrate without changing current Dealer 040–053 or POSNEXT 001–039 history.
2. Fresh read-only **current production ledger** reconciliation and approved encrypted **masked production backup + private-media/R2 restore and failback drill** are not certified by CP83. Past read-only audit saw 27 migrations to `031` at that time; do not assert present live state.
3. Physical barcode/QR 38mm printer, POS58/POS80 printers, scanner and cash drawer hardware merchant witnessed UAT remain separate. Synthetic browser results do not certify actual printing or scans.
4. Customer consent for marketing must not be inferred from existing phone numbers. No sending WhatsApp/SMS/promotional campaigns before independent consent/privacy opt-in and provider onboarding.
5. Bank/bKash Merchant settlement is still `NOT_CONFIGURED`. CP73 half-commission is a preview, not an earned payable or payout authorization; refund/withholding/reversal and independent Finance release rules remain unresolved. Keep all Dealer application, public terms, finance writes and payout flags **OFF**.
6. Latest `main` can move after this snapshot, so A00 must rerun exact-SHA code, finance integration, migration manifest and security acceptance before any approved cutover. Latest-main Walk-in UI code was merged, but its real Shop/Mailpit browser E2E is **not** included in this report.
7. No signed release checklist, legally approved contracts/privacy/refund, explicit Owner GO, credential provisioning, private restore certification or production change window here.

**Decision:** CP83 reviewed-source + POSNEXT + Dealer **combined development integration implemented and tested**. This is not a production release or permission to apply migrations. **NO-GO** until release blockers above are resolved.
