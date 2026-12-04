# Ozzyl POS V1.1 — Feature Inventory, Competitor Gap & Priority Roadmap
তারিখ: ২০২৬-১২-০৪ | অবস্থা: Active planning baseline; implementation authorization নয়।
Baseline: GitHub main `b5c5a0805779607572a30574273464b7de38a823` (৩ ডিসেম্বরের direct-release checkout-ও একই SHA)। Running image: `ozzyl-billing:direct-v1-20261203`, created 2026-12-03 17:48 UTC (23:48 BST), Docker health healthy। Image revision label অনুপস্থিত; source-to-image SHA independently নিশ্চিত নয়। Public /api/health 403; authenticated live transaction বা merchant/device UAT এই audit-এ করা হয়নি। পুরোনো README-এর V1 exclusion list historical; current code এবং verified release receipts precedence পাবে।

## ১. ব্যবহারের নিয়ম
- I = source/UI/API implementation পাওয়া গেছে; সব tenant-এ চালু বা production acceptance PASS দাবি নয়।
- P = আংশিক, gated, বা workflow interoperability সীমিত।
- U = evidence অপর্যাপ্ত/অনুসন্ধানে পাওয়া যায়নি; absence প্রমাণ নয়।
- N = নির্দিষ্ট capability অনুপস্থিত (যেমন completed offline sale; draft আছে)।
- V = live acceptance evidence পৃথকভাবে record করতে হবে। প্রতিটি I/P-এর activation, role, branch, provider, schema এবং business-type applicability পরীক্ষা করতে হবে।
- P0 = দৈনন্দিন core operation/বিক্রয় readiness বা data safety blocker; P1 = উচ্চ business value, target customer নির্ভর; P2 = advanced/optional differentiation; P3 = পৃথক vertical বা future demand। Priority নতুন implementation order নয়: আগে discover/reuse, then verify/fix। বিদ্যমান I-কে পুনর্নির্মাণ নয়। P0 offline গবেষণা/contract আগে, নিরাপদ implementation পরে; offline বাধ্যতামূলক না হলে connected-only pilot চালানো যায়।
- Retail-first: ছোট দোকানে optional complex modules hide; settings-driven business presets। Web+Android shared frontend/backend; canonical DB, permissions, migrations, stock/financial writers unchanged unless reviewed task explicitly requires extension। Billing page-এর visual redesign বর্তমান অন্য-page UX scope থেকে বাদ; functional defect পৃথকভাবে scope করা যাবে। কোনো arbitrary KB/data budget নয়।
- এটি roadmap, owner-approved feature implementation বা blanket migration/deployment authorization নয়। AGENTS.md ও current risk-based QA policy follow।

## ২. Feature inventory (current source audit)
প্রতিটি row-এর priority মানে gap/verification-এর গুরুত্ব। I-তে কাজ হলো acceptance/polish, নতুন implementation নয়। Source anchors baseline-relative; implementation presence and live availability separate.

| ID | Capability | State | Priority | Evidence / remaining |
|---|---|---|---|---|
| B01 | Quick sale, product/customer search, barcode, discounts, server totals | I | P0 | web/BillingWorkspace.tsx, web/main.tsx; verify standard checkout, speed, receipt |
| B02 | Cash/manual mobile/bank, credit, advance, later collection | I | P0 | src/app.ts, src/order-delivery-routes.ts; actual external settlement not implied |
| B03 | Hold/resume across devices | I/P | P0 | src/commerce/held-cart-routes.ts, web/commerce/; offer combinations limited |
| B04 | Full/partial return, exchange, void/reprint, immutable history | I | P0 | src/retail/refund-routes.ts, src/commerce/exchange-routes.ts; original invoice/stock/payment parity |
| B05 | Partial delivery, reservation, pickup, tracked order | I | P0 | web/TrackedOrders.tsx, src/order-delivery-routes.ts, src/branch/g16-routes.ts |
| B06 | Cash register shift, opening/closing, cash movements | I | P0 | web/retail/CashShifts.tsx; actual physical cash reconciliation |
| B07 | PDF, digital invoice link, receipt templates/QR, instant print | I | P0 | web/InvoiceTemplates.tsx, web/PublicCustomerInvoice.tsx, web/InstantPrintWorkspace.tsx |
| B08 | Offline item-only draft | I/P | P0 | web/commerce/G15ConnectedOfflinePanel.tsx explicitly no sale |
| B09 | Completed offline sale and authoritative resync | N | P0-design / P1-delivery | durable queue/idempotency/conflict policy; no fake paid receipt |
| B10 | Customer display, gift card/store credit | U | P2 | discover first; gift liability/refund controls |
| B11 | Integrated payment capture/settlement | P/U | P1 | separate merchant payment from SaaS subscription and manual recording |
| I01 | Catalog, categories, image, SKU, barcode aliases, CSV import, variants | I | P0 | web/retail/ProductCsvImport.tsx, ProductVariantManager.tsx, src/retail/catalog-routes.ts |
| I02 | Optional stock, low stock, stock count, reconciliation | I | P0 | src/retail/stock-alert-routes.ts, stock-cycle-routes.ts; verify stock ledger |
| I03 | Branch/warehouse/grants, transfer, opening stock, transit losses | I | P0 for chains | src/branch/g16-routes.ts, g16-transfers.ts, web/retail/G16BranchWorkspace.tsx |
| I04 | Carton/box/piece, sealed pack, open/repack, bundle, weight barcode | I | P0 for wholesale | src/commerce/mus03-pack-routes.ts, mus03-bundle-routes.ts, mus04-scale-routes.ts |
| I05 | Serial/IMEI, batch/expiry, FEFO, damaged/quarantine | I | P0 for verticals | src/electronics-serial-routes.ts, src/pharmacy/batch-routes.ts, src/branch/ |
| I06 | Demand forecasting, reorder suggestion, automatic replenishment | U/P | P2 | reuse stock alerts/product analytics; reviewed PO suggestions before automation |
| S01 | Supplier, purchasing, GRN, payable, settlement, supplier return | I | P0 for inventory shops | web/retail/SupplierPurchases.tsx, src/retail/purchase-routes.ts, src/branch/g16-supplier-return.ts |
| S02 | Multi-unit procurement, purchase cost | I | P0 | src/retail/supplier-pack-factors.ts, src/branch/g16-receiving.ts |
| S03 | Supplier quote comparison, lead-time/performance analytics | U | P2 | verify actual supplier tools before extending |
| F01 | Expenses, voucher, partial payment, sales/collection reports | I | P0 | web/ExpenseManagement.tsx, web/ExpenseVoucher.tsx, src/expense-routes.ts |
| F02 | Cashflow, due, supplier payable, gross margin/COGS, daily/monthly report | I | P0 | src/report-cashflow.ts, src/retail/ri06-verified-gross-margin.ts, ri06-daily-monthly-service.ts |
| F03 | Payment corrections, reconciliation, refunds | I/P | P0 | web/retail/OwnerReconciliation.tsx, src/retail/g13-reconciliation-routes.ts; provider acceptance separate |
| F04 | Full double-entry GL, chart of accounts, trial balance, balance sheet, period close | U/P | P1 | existing operational finance not a full accounting ERP; separate owner-approved design |
| F05 | Bank statement import/automatic matching | U | P1/P2 | confirm bank feeds, avoid duplicate cash recognition |
| F06 | VAT calculation/settings | P | P1 / P0 if regulated | src/retail/tax-routes.ts uses taxQaActivationAvailable; do not assume production enabled |
| F07 | NBR Mushak 6.3/EFD/SDC applicable fiscal compliance | U/P | P1 / P0 if required | ordinary invoice not fiscal certificate; review applicable law, authorization and device requirements separately |
| C01 | Customer profile, quick lookup, history, due, customer analytics | I | P0 | web/CustomerManagement.tsx, src/customer-intelligence-routes.ts |
| C02 | Loyalty points, tier/wholesale, coupon/referral, consent, campaign | I/P | P1 | src/g11-loyalty-routes.ts, g11-coupon-routes.ts, g11-campaign-draft-routes.ts |
| C03 | Promotion compatibility across Hold, bundle, selling unit, returns | P | P1 | web/main.tsx restrictions; preserve safety until reviewed canonical stacking rules |
| C04 | SMS and Meta marketing/callbacks | P | P1 | src/pos-transactional-sms-routes.ts, g11-meta-webhook-routes.ts; merchant/provider activation verify |
| E01 | Storefront, categories/images, online ordering, shared inventory | I/P | P0 | web/PublicStorefront.tsx, src/storefront-routes.ts; product visibility friction |
| E02 | Custom domain, Pathao, Steadfast | I/P | P1 | src/storefront-custom-domains.ts, storefront-courier-routes.ts, courier-providers/; live credentials/TLS not verified |
| E03 | Storefront publishing workflow | P | P0 | src/storefront-routes.ts: public catalog requires active + storefront_published + unit_code PCS; verify tenant settings, stock, cache; no blanket auto-publish |
| E04 | Cross-channel returns, fulfillment, online PSP settlement | P/U | P1 | connected end-to-end order and inventory/payment parity |
| E05 | Theme builder, SEO, abandoned carts, product feed, storefront variants/units | U/P | P1/P2 | reuse OnlineStoreSettings and public routes; explicit visibility/consent |
| P01 | Pharmacy medicine search, batch/expiry/FEFO, unit-aware dispensing | I | P0 for pharmacy | web/pharmacy/MedicineMasterLookup.tsx, src/pharmacy/ |
| P02 | Recall, quarantine, expiry disposal, original-batch and supplier returns | I/P | P0 for pharmacy | src/pharmacy/, src/branch/; verify custody/valuation lineage |
| P03 | Prescription-specific OCR, clinical safety/interaction alerts | U | P3 | generic document scan is not clinical validation; separate scope and qualified data |
| W01 | Serial, warranty, equal/upgrade/downgrade exchange | I | P0 for electronics | web/WarrantyManagement.tsx, WarrantyExchangePanel.tsx, src/warranty-exchange-routes.ts |
| W02 | EMI installment collection, dashboard and reports | I | P0 for electronics | web/ShowroomEmiDashboard.tsx, src/showroom-emi-routes.ts |
| W03 | Repair job card, technician assignment, service center | U | P2 | optional vertical; customer device custody and warranty link |
| H01 | Owner/cashier RBAC, branch access, staff lifecycle, audit, staff sales | I | P0 | src/retail/staff-lifecycle-routes.ts, audit-routes.ts, src/branch/branch-grant-repository.ts |
| H02 | Attendance, payroll, staff sales target/commission | U | P1/P2 | do not confuse SaaS dealer commission with merchant staff payroll |
| D01 | Web/mobile responsive, Bangla/English, shared Android camera | I | P0 | web/i18n.tsx, MobileAppNavigation.tsx, NativeCameraScanner.tsx |
| D02 | USB/Bluetooth/native thermal and file exports; hardware self-test | I/P | P0 | web/native-usb-printer.ts, bluetooth-printer.ts, web/retail/HardwareSelfTest.tsx; physical device acceptance pending |
| D03 | Signed Android public distribution; iOS native | P/U | P1/P3 | implementation/debug APK not public store approval |
| X01 | Multi-tenant SaaS signup, owner/cashier, onboarding, account security | I | P0 | web/SecureAuth.tsx, SaaSDashboard.tsx, AccountSecurity.tsx; verify trial/tenant roles |
| X02 | SaaS dealer/admin portal, subscription lifecycle | I/P | P1 | web/dealer-portal/, platform-dealers/; manual SaaS collection not merchant payment gateway |
| X03 | Restaurant tables, KOT/KDS, recipe, dining service | U | P3 | standalone opt-in vertical, not core retail release blocker |

## ৩. Competitor benchmark (official vendor material; 2026-12-04)
Vendor claims are capability examples, not independently tested parity or comparative scores. Plan/region/hardware restrictions apply.
| Benchmark | Strength | Ozzyl implication |
|---|---|---|
| Loyverse | simple checkout, loyalty, offline sales with restrictions, customer display | P0 cashier UX, offline design; P2 display |
| Shopify POS | omnichannel inventory, store fulfillment, gift card lifecycle | P0 publishing and order parity; P1 storefront/fulfillment; P2 gift card |
| Lightspeed Retail | purchasing, stock visibility, demand forecasting and suggested POs | keep existing stock/GRN; P2 forecasting |
| Odoo POS | temporary offline operation, POS sessions and traceable accounting | offline contract and P1 accounting integration/design |
| MondayPOS (Bangladesh) | vendor advertises offline, local accounting/VAT, multi-outlet and HR | local payment, applicable VAT, Bengali workflows and target-segment readiness |

Official references:
- https://loyverse.com/features
- https://help.loyverse.com/help/offline-work-of-pos
- https://help.shopify.com/en/manual/intro-to-shopify/shopify-pos-launch-checklist
- https://help.shopify.com/en/manual/sell-in-person/shopify-pos/payment-management/gift-cards
- https://x-series-support.lightspeedhq.com/hc/en-us/articles/27946369696027-Using-demand-forecasting-with-reports-to-create-purchase-orders
- https://www.odoo.com/documentation/19.0/applications/sales/point_of_sale/use.html
- https://mondaypos.com/features
- https://mondaypos.com/modules/accounting

## ৪. Execution roadmap / master backlog
সব ticket initial OPEN (verification backlog সহ); priority is proposed, not completed. কোনো parallel agent একই canonical writer/UI/API duplicate করবে না। A00 owns integration. Each ticket update includes owner, base/implemented SHA, tests, live state and blocker.

| Ticket | Priority | Work and concrete acceptance |
|---|---|---|
| V11-01 | P0 | Inventory/activation matrix: roles, settings, business presets and supported combinations. Synthetic tenants only; verify positive/negative permissions, no customer-data writes. Mark I/P/U accurately. |
| V11-02 | P0 | Storefront visibility: active/published/unit policy, publish preview, clear hidden reason, merchant-selected bulk publish, shared canonical availability. Test published/unpublished/archived/non-PCS, two-tenant isolation, cache refresh, order reservation. Never silently expose private catalog. |
| V11-03 | P0 | All non-billing pages UX: consistent typography, padding, spacing, responsive tables, dialog/focus, loading/error/empty states, navigation, settings help; mobile and desktop visual acceptance; no billing visual edits, no arbitrary KB budget. |
| V11-04 | P0 | Onboarding: preset Retail/Grocery/Wholesale/Pharmacy/Electronics/Online; configurable optional modules, walk-in flows, first bill and restore settings; avoid forced complex features. |
| V11-05 | P0 | Verify real workflows: sell/hold/return/exchange/dues/GRN/transfer/batch/serial/cash close/financial reports; exactly-once, source-linked ledger, no cross-tenant leakage. Reuse existing valid tests. |
| V11-06 | P0 | Hardware/native smoke: browser + Android camera, USB/Bluetooth receipt, paper sizes, reconnect, duplicate print protection, cash drawer where supported; actual device matrix distinct from emulator. |
| V11-07 | P0 design; P1 implementation | Offline continuity: reuse G15 drafts; documented permitted offline sale class, durable encrypted/minimal queue, provisional vs committed state, stock concurrency, reconnect, retry/idempotency, duplicate prevention, auth expiry, shared-device safety. No offline refund/credit/serial or external payment until separately proven. Owner approves scope before implementation. |
| V11-08 | P1 | Accounting design: canonical operational events to balanced postings, COA/ledger/trial balance/P&L/balance sheet/close, adjustments/reversals, opening balance and reconciliation. No second financial source of truth. |
| V11-09 | P1 | Local merchant payment: bKash/Nagad/Bangla QR eligible provider contracts, sandbox signatures and idempotent capture/refund/reconciliation, verified settlement only; credentials handled separately. |
| V11-10 | P1; regulated P0 | VAT/Mushak: applicable requirements review, tax rounding/snapshot, fiscal receipt/credit note and any required approved device/registration. No compliance claim absent evidence. |
| V11-11 | P1 | Storefront V2: multi-channel fulfillment/return, supported variants, SEO/theme settings, domain/courier/payment live tests. Reuse canonical catalog/order/stock. |
| V11-12 | P1 | Coupon/loyalty/hold/bundle/unit compatibility: explicit supported combination matrix, deterministic pricing, refund points parity, stale quote rejection; no unsafe stacking. |
| V11-13 | P1/P2 | Merchant staff attendance/commission/payroll and targets based on actual demand; separate dealer commission. |
| V11-14 | P1 | Android signed release readiness, version/update policy, privacy disclosures and device UAT. |
| V11-15 | P2 | Forecast/reorder: lead time, stockout-aware demand, minimum stock and reviewed purchase draft; no autonomous purchasing by default. |
| V11-16 | P2 | Supplier performance/quotation, customer display, gift card liabilities and repair workflow; independent optional capabilities. |
| V11-17 | P3 | Restaurant KOT/KDS/table/recipe and iOS only if target market justifies; separate contract, not V1.1 blocker. |

Recommended sequence: V11-01/02/03/04/05/06 and V11-07 design first. Parallel non-overlapping tracks permitted; shared file ownership explicit. Confirm P0 targeted outcomes before expanding P1. Pharmacy/electronics vertical P0 checks mandatory when marketed to those merchants; local VAT applicability decided before onboarding regulated businesses.

## ৪.১ Progress log — ২০২৬-১২-০৪
- V11-01: DISCOVERY; source audit already recorded. Per-tenant activation and role acceptance still pending.
- V11-02: IN_PROGRESS; first slice reuses existing OnlineStoreSettings, shared storefront policy and existing PATCH API. Separates saved store activation from unsaved toggle, configured publish flag from public eligibility; displays inactive/non-PCS/unpublished/store-disabled reasons and sold-out state; allows unpublishing previously published but now ineligible product. No automatic exposure, stock mutation, schema or checkout changes.
- Local checks: storefront-policy 5/5 PASS (includes seven publication-state assertions); TypeScript PASS; git diff --check PASS. Actual merchant product root cause, selected bulk publish, authenticated two-tenant browser/API checks, and production verification remain open. This slice is not full V11-02 completion.
- V11-02 follow-up: selected page-local bulk publish through existing owner PATCH route (explicit confirmation, no auto-publish, ineligible items excluded, per-product failure and retry, archived published item can be unpublished). Operations are individual audited writes, not an atomic bulk transaction. Browser mock acceptance on 390px mobile PASS 1/1: cancellation, selected-only writes, partial failure/retry, inactive unpublish, saved vs unsaved activation, sold-out status, no horizontal overflow. Storefront policy 5/5 PASS; full build including typecheck PASS; diff check PASS. Initial test harness uncheck timing corrected to click + await server-confirmed state.
- Initial 235-file local QA evidence: a throwaway isolated PostgreSQL 18/Node namespace (not retained as a duplicate runner) verified 235/235 forward + no-op replay and original buyer/order integration 6/6 PASS with two-tenant, publication, reservation and idempotency coverage. Shared QA first hit `A00_PHARMACY_PRIVATE_ROLE_ALREADY_EXISTS` and was left unchanged; temporary namespace containers were cleaned up. This historical proof predates the 250 migration; the current 236-file canonical runner is `node scripts/verify-storefront-fresh-cluster.mjs`.
- Production **READ-ONLY** diagnosis (2026-12-04): 8 shops, 1 enabled storefront, 7 catalog products (7 active), 2 publication flags ON, 2 active/PCS published, 2 currently meet enabled-store listing predicate. Remaining 5 are not published; never auto-expose private products. This aggregate does not establish a specific merchant identity or explain why a particular shop's website is empty. Product per-merchant owner selection remains required.
- **Initial release HOLD RESOLVED:** GitHub Main `39714fe0df81634a7d0f9b8ca29d69dedbafa79a` includes reviewed `250_storefront_auto_publish.sql`, SHA-256 `117586c9d7fbc1aad3a41741fdebb41598f2ffe6d2ab5cfe9ab2907d3ba53642`, identical to the installed ledger. `node --import tsx scripts/storefront-live-ledger-readonly.ts` returns `SOURCE_LEDGER_MATCH`: installed 236, source 236, unknown/mismatched/pending/prefixError all empty. **No production migration is pending.**
- **Production release evidence:** independently running `ozzyl-billing:storefront-39714fe0` carries full exact revision label `39714fe0df81634a7d0f9b8ca29d69dedbafa79a`, created `2026-12-04T03:04:40Z`, container running/healthy and `/api/ready` returns 200. A locally built image of the same SHA had identical 10 RootFS layers; duplicate redeployment was deliberately skipped. The existing multi-overlay Compose environment was unchanged; a read-only image-only Compose config comparison passed (existing env values matched, only image differs). Do NOT replace that production stack with simplified repository `compose.yml`.
- **V11-02 Public LIVE_VERIFIED:** `node scripts/v11-02-live-storefront-public-readonly.mjs` returned `LIVE_STOREFRONT_PUBLIC_PARITY_PASS`: enabled shops 1, eligible published products 2, actual HTTP-visible products 2, disabled shop HTTP 404. This proves the deployed read path, not authenticated owner interaction or all shops' private publication preferences. No live product was published, catalog edited or payment posted.
- **Final focused acceptance:** updated 236-file migration apply 236/236 + no-op replay 236/236; dedicated fresh-PG18 owner publication suite 6/6 PASS; mobile owner browser mock 1/1 PASS. An extra experimental combined old+new suite timed out (not counted as PASS); earlier untouched original buyer/order PG integration evidence was reused. Production owner UAT for manual publishing remains separate; V11-02 functionality is merged and public-live verified, with no certification of other V11 roadmap tickets.
- Backup readiness preflight (read-only) returned FRESH_DB_MEDIA_RESTORE_MARKER from verified 2026-12-03 03:25 UTC backup, and /data had 321.15 GiB / 22.67% available at check time. **V11-02 is MERGED + VERIFIED_LOCAL + PUBLIC_LIVE_VERIFIED**, not full authenticated merchant UAT. QA fixture is dev-only and excluded from the production Vite output. This audit did not restart/redeploy the already-current live image.
- V11-03 (non-billing UI V2): independent Main integration `8569e17` contains responsive management/admin workspace upgrades; source MERGED, not independently production-verified by this audit. See [UI V2 release record](UI-V2-NON-BILLING-RELEASE-20261204-BN.md). Do not duplicate the screen changes or touch Billing Workspace styling.
- Other V11 tasks remain OPEN unless independently verified and tracked. No duplicate implementation.

## ৪.২ V11 P0 work update — ২০২৬-১২-০৪
- V11-01 DISCOVERY: existing sector-neutral five-capability registry, server-side shop activation authority, owner audit settings, deploy/provider guards verified; source & 18 relevant scanner/Android/policy tests PASS. Per-merchant authenticated enable/deny and provider acceptance still OPEN.
- V11-03 MERGED + PRODUCTION OBSERVED: Production Docker image `ozzyl-billing:ui-v2-8569e170` healthy and `/api/ready` 200; isolated Dashboard/Reports/Settings browser regression 1/1 PASS after an earlier interrupted/contended run. No source changes to Billing or report logic in this task. Full authenticated production admin UI still not asserted.
- V11-04 MERGED + LIVE_IMAGE_VERIFIED FIRST SLICE: existing Owner Settings now includes mobile-friendly Retail/Grocery/Wholesale/Pharmacy/Electronics/Online **advisory setup guide**, shop-scoped on-device preference, navigation to existing modules and clear non-activation notice; cashier hidden; no backend/schema/writer changes. Unit 1/1, mobile mock browser 1/1, TypeScript, Vite build PASS. Source SHA `a71beafddd7ac34dc9e98c300dfcd1e6c8256534` image-only deployed; running healthy, existing PG unchanged, 236/236 schema parity, public storefront 2/2; deployed bundle includes guide. [Release receipt](POS-V11-04-LIVE-RELEASE-20261204-BN.md). **Authenticated owner UAT, server-synced business preset and setting-driven module activation remain OPEN.**
- V11-06 SOFTWARE-LAYER QA: barcode/camera/Capacitor/policy 18/18 PASS plus simulated receipt/BLE 6/6 PASS. Device-specific printer, scanner and signed Android distribution **NOT** verified.
- Canonical source details and tests: [V11 P0 activation/onboarding evidence](POS-V11-P0-ACTIVATION-ONBOARDING-20261204-BN.md). Avoid duplicate systems or claiming 17-task completion.

## ৪.৩ V11-04 server-sync second slice — ২০২৬-১২-০৪
- **VERIFIED_LOCAL, not yet production**: replaces device-only guide preference with audited Owner-only shop-persisted choice on existing `shops`; **251_shop_business_focus.sql** appended to canonical 236-script lineage, no new service or feature activation. PUT requires versioned save and rechecks membership under lock; stale conflicts 409, valid business-category values only, no duplicate audit for unchanged value.
- Real fresh PostgreSQL 18: 237 applied / 237 no-op replay, integration 7/7 PASS including invalid input, cross-shop/cashier deny, owner revocation, concurrent CAS and audit. Mobile browser 1/1, unit 1/1, TypeScript PASS.
- See [Business Focus server-sync acceptance](POS-V11-04-BUSINESS-FOCUS-SYNC-20261204-BN.md). Before calling LIVE: production snapshot/ledger, guarded migration, exact image deploy, /ready and public read-path revalidation.

## ৪.৪ P0 workflow/offline/device evidence & production cutover — ২০২৬-১২-০৪
- V11-04 server-sync runtime source `3acf382` built, merged and fresh PostgreSQL 18 acceptance 237/237 migration + replay and 7/7 integration PASS. **PRODUCTION HOLD:** normal App correctly lacks privileged owner DB URL. An initial guarded migration attempt returned HOLD without changing 236 installed receipts or the healthy previous App image. Canonical migrator release requires an existing authorized operator environment; editor blocked an attempted secret handoff. Never synthesize a credential, bypass the guard or write migration history manually. [Exact cutover HOLD and safe operator runbook](POS-V11-04-PRODUCTION-CUTOVER-HOLD-20261204-BN.md).
- Recovery blocker **FIXED**: current restricted Postgres role placeholders added only to network-isolated backup restore checker; a real paired encrypted DB+media R2 download, checksum and independent restore PASS at 2026-12-04 04:18 UTC. Existing backup cron schedule and actual production roles unchanged. [Backup repair receipt](POS-V11-BACKUP-RESTORE-ROLE-REPAIR-20261204-BN.md).
- V11-05 targeted functional contract QA: refund/credits/GRN/tracked checkout 34 PASS, 1 integration SKIP; finance/margins/serial procurement 38 PASS. **Not** full connected cashier/stock/return/report device E2E.
- V11-07 existing G15 safe offline item-only drafts: 38/38 concurrency/privacy/recovery PASS plus G12 mocked Hold API/repository 21/21 PASS. **Not** completed offline financial sale; keep false-success protection and OFF activation.
- V11-06 previous scanner/camera/Android policy 18/18 plus printer/BLE simulation 6/6 PASS; physical printer, USB/HID/Android hardware, signed app releases remain unverified. [Core workflows, G15 & hardware acceptance matrix](POS-V11-P0-WORKFLOW-OFFLINE-HARDWARE-EVIDENCE-20261204-BN.md).
- P1/P2/P3 (GL accounting, Bangladesh mobile payment provider, tax compliance, payroll, predictive stock, restaurant and iOS) remain OPEN/conditional. Do not mark all 17 V11 tasks complete or activate live regulated/payment writers without provider/merchant/legal readiness.

## ৪.৫ Production V11-04 server-sync cutover — ২০২৬-১২-০৪
- **LIVE_VERIFIED** with exact image source SHA `3acf382`. Prior credential HOLD resolved through existing profile-scoped owner `migrate` Compose service, not via extracting/embedding a credential in the ordinary App, and without creating a new SQL writer.
- Live migration `251_shop_business_focus.sql` applied **236→237** by canonical migrator; exact source-ledger SHA parity 237/237, no pending/unknown/mismatched. New App healthy, PostgreSQL container unchanged, 401 anonymous Owner-only endpoint; existing 2/2 published public products still visible and disabled storefront 404. Compose other settings unchanged, only app+migrate image override.
- [Actual verified release](POS-V11-04-SERVER-SYNC-LIVE-RELEASE-20261204-BN.md). Live authenticated Owner UI cross-device walkthrough not claimed; external/regulated capabilities remain excluded.

## ৪.৬ V11-01 restricted feature activation acceptance — ২০২৬-১২-০৪
- **VERIFIED_LOCAL**: reused five-item `commerce-capability-policy` registry, existing Owner Settings UI and audited restricted PostgreSQL shop authority. No new feature system. Business Type PHARMACY/ONLINE/ELECTRONICS does NOT activate license, SMS, installments, serials, customer invoice, VAT or payments automatically. All gates remain Owner + current shop/session + provider/flag + CAS + idempotency.
- Existing capability PG test extended for current canonical 237 migrations and the verified disposable PostgreSQL 18 runner. Fresh apply/replay 237/237, integration 7/7 PASS (including different Owner vs Cashier, two tenants, revocation, concurrent CAS, audit and Business Type non-activation), mobile Settings 2/2 PASS, TypeScript PASS. No merchant production writes. [Exact acceptance and activation matrix](POS-V11-01-ACTIVATION-ACCEPTANCE-20261204-BN.md).
- V11-01 canonical settings acceptance is locally verified; real Owner/merchant adoption, external payment/provider certification and broader vertical acceptance remain OPEN.

## ৪.৭ V11-01 Owner Settings tenant-switch isolation — Production LIVE
- **Main runtime source `0f01bfe`** makes three existing Owner Settings subcomponents remount by shop ID, preventing prior-shop pending UI state from leaking across a shop change. No Billing visuals or financial code touched. TypeScript PASS; 390px Owner Settings browser tests 2/2 PASS.
- New image `ozzyl-billing:v11-01-settings-0f01bfe-20261204` built and **deployed** through guarded image-only 12→13 Compose overlays; exact OCI revision, app healthy, 237/237 migration unchanged, PostgreSQL container unchanged, private backup fresh and public storefront parity PASS. [Actual image-only release evidence](POS-V11-01-SETTINGS-TENANT-SWITCH-LIVE-RELEASE-20261204-BN.md).
- Merchant authenticated live multi-shop testing and physical device acceptance are still separate. No extra feature is enabled.

## ৪.৮ V11-05 connected Online Order and Return acceptance — ২০২৬-১২-০৪
- **VERIFIED_LOCAL (connected subset):** extended original Fresh PostgreSQL 18 Storefront Owner publication suite to exercise real Buyer Request → Owner Accept → Canonical Invoice → reserved stock → partial physical handover → inspected return + credit and reservation release.
- Last-piece parallel Owner acceptance: one 200 / one 409, exactly one invoice and stock reservation; stale buyer price rejected without an invoice. Buyer/Owner identical idempotency retries do not double post. Different merchant Owner cannot accept or see invoices. Unpaid returns never invent cash refunds.
- `node scripts/verify-storefront-fresh-cluster.mjs`: 237 applied + 237 no-op replay; **6/6 PASS, 0 FAIL, 0 SKIP** on isolated local PostgreSQL 18. No production changes. Existing separate 55492/55493 serial runner skipped because those QA ports were occupied; no process interrupted. [Evidence and remaining connected core workflow gaps](POS-V11-05-CONNECTED-ORDER-RETURN-PG18-ACCEPTANCE-20261204-BN.md).
- V11-05 broader cash shift, GRN, offline financial posting, reporting, hardware and live merchant UAT are still OPEN; do not claim V11-05 globally complete.

## ৪.৯ V11-14 Android current-bundle QA package — ২০২৬-১২-০৪
- **VERIFIED_LOCAL (debug APK only)**. Existing shared Capacitor Android project synced the latest bundled React code and built offline with `/opt/android-sdk`. Existing `android/app/build.gradle` bumped versionCode **12→13**, versionName `1.2.10-v11-qa.20261204`; package `com.ozzyl.billing` unchanged.
- `mobile:android:sync`, `PACKAGE_CONFIG_PASS`, portable Gradle tests 3/3, Gradle `assembleDebug` PASS; `aapt` identity and `apksigner` APK v2 signature PASS. QA SHA-256 `cee00d4387f10e0737d17d9b7fd6cb08d7ef5a0545d690a81d51e8fca32f90af`. No attached ADB devices. [Android QA evidence and explicit signed/physical release gates](POS-V11-14-ANDROID-DEBUG-READINESS-20261204-BN.md).
- No Production-signed APK/AAB, Owner key, Play publication or physical printer/scanner claim. No production POS merchant data changed.

## ৪.১০ V11-05 connected Cash Shift, GRN, physical Cash Refund & monthly reporting — ২০২৬-১২-০৪
- **VERIFIED_LOCAL (expanded P0 connected suite, not full V1.1 release):** Reused preexisting canonical Cash Shift, physical refund payout and Supplier/GRN tests on the same fresh isolated PostgreSQL 18 runner with a named-container/loopback/random-database identity check. New QA-only restricted random refund executor login used; no Production credential.
- Same executable current 237 migration manifest: 237 apply, 237 no-op replay; **28/28 PASS, 0 FAIL, 0 SKIP** (including 18 nested physical-cash-refund cases). Tested Owner/Cashier drawer attribution, cash-close and paid-out, insufficient drawer balance, forged refunds, immutable physical payout; supplier partial/final GRN, payable settlement, two-tenant authorization; daily and month-to-date cash/refund/expense reporting and both CSV exports.
- Old A06 cross-day fixture attempted direct privileged invoice timestamp alteration and correctly got `G16_FIN_ISSUED_AT_IMMUTABLE`; it was left unchanged. New current-contract report test uses canonical API and real event-date recording. No weakening of historical financial/stock security, no second reporting engine, no live writes. [Exact commands and source-backed evidence](POS-V11-05-FINANCE-GRN-CASH-REFUND-PG18-20261204-BN.md).
- Remaining: real authenticated merchant E2E, physical hardware, offline financial posting, GL/provider payments/VAT/Play release and specialized branch/serial/expiry variations are OPEN.

## ৪.১১ V11-15 Owner Reorder planning simulation / V11-03 Shop state fence — ২০২৬-১২-০৪
- **Verified source/browser QA:** Original Product Intelligence already computed reorder suggestions, so it was reused rather than replaced. Shared `reorderForScenario` now serves the default server 30+7+3 formula **and** a bilingual Owner-only UI scenario with 30-day fixed coverage and user-adjustable estimated lead (0–90)/safety (0–30) days. Exact BigInt base units, reserved-stock exclusion, stock movement quality, 30-day history and fail-closed bounds intact. No saved settings, purchase drafts, PO automation, money, stock or schema changes.
- Added React `key={shop.id}` remount to non-Billing shop-sensitive Catalog/Stock/Staff/Audit/Branding/Tax/Account Settings forms. **Billing page design unchanged.** UI/source tests: 17/17 product intelligence, 13/13 i18n, Chrome 390px 1/1 scenario/reset/invalid, Admin non-Billing browser 1/1 (desktop/mobile, light/dark), G15 Offline 38/38 existing, TS/Vite/Capacitor preflight PASS. Android internal QA **versionCode 14** debug APK v2 verified, not Production-signed/Play. [Evidence and remaining scope](POS-V11-15-REORDER-SCENARIO-WEB-ANDROID-20261204-BN.md).
- **Web LIVE VERIFIED:** source Main `d54290f` deployed as healthy image `ozzyl-billing:v11-15-reorder-d54290f-20261204`, guarded 13-overlay app-image-only cutover `V11_REORDER_IMAGE_RELEASE_PASS`, already-live `V11_REORDER_IMAGE_ALREADY_LIVE_PASS`, PostgreSQL container unchanged, 237/237 ledger, public storefront 2/2 and anonymous Owner denial 401. No customer/stock data changed by the deployment. [Exact release evidence](POS-V11-15-REORDER-SCENARIO-WEB-ANDROID-20261204-BN.md).
- V11-15 overall status **PARTIAL** despite Web release; supplier lead-time evidence and reviewed purchase draft remain OPEN, and Android v14 is local debug-only, not installed/signed Play/physical-device verified.

## ৪.১২ V11-15 Reorder → canonical Purchase Draft manual handoff — ২০২৬-১২-০৪
- Existing Owner Product Intelligence now offers a **Review in purchase draft** action only when a current verified, positive reorder suggestion exists. The single existing Supplier Purchase form is reused; exact shop/product ID & sales unit are rechecked against current active catalog before preselecting the product. No supplier/pack count/pack contents/unit cost is inferred. Owner manually verifies required fields and explicitly submits a standard Purchase **DRAFT**; this is never an automatic order, payment, GRN, invoice or stock post.
- **VERIFIED_LOCAL:** pure 3/3 handoff and combined Product Intelligence/i18n 33/33 unit tests, Chrome 390px matching/mismatching product navigation 1/1 (0 API POST), RI02 scenario regression 1/1, TypeScript/build & Capacitor sync PASS; Android debug package versionCode 15 signed with debug key (not customer/Play). Canonical PG18 Purchase/Cash 28/28 evidence from prior Main reused because no financial writer changed. [Source and test detail](POS-V11-15-REORDER-PURCHASE-MANUAL-HANDOFF-20261204-BN.md).
- **Web LIVE VERIFIED:** Source `139ffd1` deployed as healthy `ozzyl-billing:v11-15-po-handoff-139ffd1-20261204` with 14-overlay app-image-only guarded cutover `V11_PO_HANDOFF_IMAGE_RELEASE_PASS` and no-op `V11_PO_HANDOFF_IMAGE_ALREADY_LIVE_PASS`, 237/237 migration ledger, PG container unchanged and Storefront public products 2/2. [Exact source, rollback and verification](POS-V11-15-REORDER-PURCHASE-MANUAL-HANDOFF-20261204-BN.md).
- Real supplier lead-time performance and validated quote/cost remain OPEN; manual reviewed PO functionality only. No authenticated merchant live purchase performed in release QA, Android is only debug QA, and V1.1 remains incomplete.

## ৪.১৩ V11-06 Physical Hardware Operator Checklist — ২০২৬-১২-০৪
- Reused existing `HardwareSelfTest` in Print Settings; added bilingual operator-reported real-device checks (scanner, paper size, Bengali font, margins, feed, cutter, reconnect), copyable **local-only** evidence, Android-only read-only attached USB printer discovery via existing native adapter, and vendor-neutral NOT A SALE sample print. No scanner/barcode/PII or device ID stored/uploaded; no auto-print or fake hardware certification. Paper-profile switch resets old checks.
- **Web LIVE VERIFIED:** reviewed source Main `93d1e95`, running image `ozzyl-billing:v11-06-device-93d1e95-20261204` Healthy. Guarded app-image-only `V11_HARDWARE_IMAGE_RELEASE_PASS` / no-op `V11_HARDWARE_IMAGE_ALREADY_LIVE_PASS`, 15 original Compose overlays preserved, PostgreSQL unchanged, migration 237/237, Storefront public 2/2. Local QA: 7/7 safety+USB unit tests, 3/3 Chrome scanner/checklist/sample browser tests at 390px, TypeScript/Web/Capacitor and Android v16 debug APK signing/config PASS. [Exact source, rollback and release evidence](POS-V11-06-HARDWARE-OPERATOR-QA-20261204-BN.md). **Physical** scanner/printer, real-device restart, native QA, signed public Android and merchant installation remain OPEN.

## ৪.১৪ V11-07 G15 Offline Catalog price-at-rest privacy — ২০২৬-১২-০৪
- **Current-schema privacy fix (verified locally):** G15 opted-in Offline Draft formerly cached catalog `unitPriceMinor` in IndexedDB; this nonfinancial catalog cache now **does not persist price**. Existing v1 catalog records are scrubbed with the same IndexedDB revision CAS when that authenticated actor next reads them; no cross-actor scan, draft deletion, synthetic payment, stock write, schema migration or local database duplication. Fresh server price in memory now **always needs explicit operator review and acknowledgment** before reusing the original G12 Hold-only sync.
- **41/41** existing + new G15 concurrent recovery/price tests PASS, real Chromium IndexedDB **2/2** new cache/reload/legacy price scrub PASS, TypeScript/Web/Capacitor build PASS, Android internal QA **v17** debug APK v2 signed (not Play). [Exact source, tests, upgrade and release status](POS-V11-07-OFFLINE-PRICE-PRIVACY-20261204-BN.md).
- **Web LIVE VERIFIED:** Main source `43b0fde` now running as healthy `ozzyl-billing:v11-07-g15-43b0fde-20261204`. Guarded 16-overlay app-image-only `V11_G15_PRIVACY_IMAGE_RELEASE_PASS` + no-op `V11_G15_PRIVACY_IMAGE_ALREADY_LIVE_PASS`; same PG container, source ledger 237/237, Storefront 2/2, no G15 auto-activation. [Release receipt](POS-V11-07-OFFLINE-PRICE-PRIVACY-20261204-BN.md).
- **Open:** completed offline financial sale, encrypted Android financial queue, actual on-device private data migration, verified provider payout, GL and VAT certification. Existing G15 default OFF and never auto-posts.

## ৪.১৫ V11-08 General Ledger — Existing G16 Finance Source Readiness — ২০২৬-১২-০৪
- Reused single Owner-only G16 Finance Period API: `G16AccountingReadiness` in the existing non-Billing G16 Finance page. Read-only shop-level checks for 11 canonical event kinds, physical COGS/recorded operating source coverage and exact/unknown historical due. Future GL blockers are explicit; **no journal, COA, trial balance, audited profit or verified bank balance** is fabricated, no source writer/DB/API changed.
- **VERIFIED_LOCAL:** 6/6 pure fail-closed contract tests; 2/2 Chromium 390px browser tests for complete/incomplete source, GL OFF and zero financial API POSTs; TypeScript/Web/Capacitor build PASS; Android v18 local QA APK v2 debug signature PASS (not production signed). [Implementation and exact remaining GL architecture](POS-V11-08-GL-SOURCE-READINESS-20261204-BN.md).
- **Web LIVE VERIFIED:** source `25f5716` running healthy as `ozzyl-billing:v11-08-gl-readiness-25f5716-20261204`, guarded 17-overlay image-only `V11_GL_READINESS_IMAGE_RELEASE_PASS` and no-op `V11_GL_READINESS_IMAGE_ALREADY_LIVE_PASS`, PG container unchanged, migration ledger 237/237, Storefront 2/2. [Exact deployed source and recovery evidence](POS-V11-08-GL-SOURCE-READINESS-20261204-BN.md).
- V11-08 full accounting remains **OPEN**: tenant-specific COA/opening balances, canonical exactly-once debit/credit journal, reconciliation/reversals, verified payment settlement, Trial Balance and period close.

## ৪.১৬ V11-09 Owner Chart of Accounts Setup — ২০২৬-১২-০৪
- New **forward-only 252** table `gl_chart_accounts` stores per-shop Code/Name/Category/Active and optimistic Revision only; **no balances or journal**, default empty. Owner session-bound SECURITY DEFINER read/write, restrictive app SQL grants, forced RLS and composite shop/code uniqueness. Reuses G16 Owner UI for bilingual-friendly, compact setup. Source Readiness now reflects CoA setup available while historical GL posting remains OFF.
- **VERIFIED_LOCAL:** exact SQL252 in disposable PG18 fixture including Owner vs Cashier, two-shop isolation, tampered bearer, generic role DML denial, replay, stale conflict and 200-account cap; 12/12 combined migration/readiness targeted tests; 2/2 Chrome 390px chart UI tests, zero financial writes; Android v19 debug QA package built/signed, NOT Play. [Exact reviewed code, known QA scope, release & missing GL milestones](POS-V11-09-GL-OWNER-CHART-20261204-BN.md).
- **WEB LIVE VERIFIED:** source `9df61ec` deployed as healthy `ozzyl-billing:v11-09-gl-chart-9df61ec-20261204`. Guarded GL252 migration `GL252_ADMISSION_PASS`: 237→238 source-aligned receipts, empty default chart, forced RLS, app role table DML denied. Guarded App-image-only `V11_GL_CHART_IMAGE_RELEASE_PASS`, repeat `V11_GL_CHART_IMAGE_ALREADY_LIVE_PASS`, 18 existing Compose overlays preserved, PG container unchanged, Owner anonymous Chart GET 401, public Storefront 2/2. [Migration, rollback, tests, exact live receipts](POS-V11-09-GL-OWNER-CHART-20261204-BN.md).
- **OPEN:** fiscal period configuration, opening balances, source-ledger posting, account-event mapping, debit-credit balancing, Trial Balance, close and audited Net Profit. No provider/finance writer activation.

## ৪.১৭ V11-10 Owner Accounting Period Calendar — ২০২৬-১২-০৪
- Shop Owner fiscal-year start month (1–12), fixed Dhaka timezone and Monthly cadence; **configuration only**. Saved state requires canonical revision proof. Strict date-window/leap-year preview, no actual account period opened/closed, no financial report date filter changed. New **forward-only 253** with owner session-proven SQL functions and forced RLS, generic App table grants denied; no journal/amounts.
- **VERIFIED_LOCAL:** exact new 253 SQL on isolated PG18 fixture, 15/15 combined tests, 2/2 Chromium mobile 390px, TypeScript PASS. [Scope, exact QA, admission and remaining blockers](POS-V11-10-FISCAL-CALENDAR-20261204-BN.md). Local acceptance is distinct from the live release receipt below.
- **WEB LIVE VERIFIED:** source `614c287` deployed as healthy `ozzyl-billing:v11-10-fiscal-614c287-20261204`. Guarded GL253 migration **`GL253_ADMISSION_PASS`** advances exact 238→239 receipts with empty default policy/forced RLS/no app SQL table grants; guarded **`V11_FISCAL_IMAGE_RELEASE_PASS`** and no-op **`V11_FISCAL_IMAGE_ALREADY_LIVE_PASS`** preserve 19 Compose overlays and PG container. Anonymous calendar GET 401, Storefront 2/2, source ledger 239/239. [Exact evidence and rollback instructions](POS-V11-10-FISCAL-CALENDAR-20261204-BN.md).
- **OPEN:** actual accounting periods, journal effective date, opening balances, double-entry/GL reconciliation, period close and Trial Balance.

## ৪.১৮ V11-11 Opening Balance Evidence Checklist — ২০২৬-১২-০৪
- Existing G16 Owner Finance snapshot reuse; explicit shop-level source provenance, Dhaka **recorded-time opening cutoff**, complete-day boundary and unknown-invoice verification. Only confirmed POS-recorded customer due may be shown as a **partial historical A/R checkpoint**, never as an official opening balance. Old off-system debt, physical cash, provider bank/mobile, stock asset cost, supplier A/P, tax liabilities and owner equity are always unverified until independent source reconciliation.
- **VERIFIED_LOCAL:** no new DB/API/writer/migration, 21/21 combined targeted evidence/accounting/migration tests, 2/2 Chromium opening evidence plus 2/2 preexisting GL Chromium at 390px, TypeScript/Web/Capacitor PASS, Android QA v21 debug signed (not production). `canImportOpeningBalances=false`, `canPostJournal=false`, period Open/Close OFF. [Exact proof and gaps](POS-V11-11-OPENING-BALANCE-EVIDENCE-20261204-BN.md).
- **WEB LIVE VERIFIED:** source `6290e06` deployed as healthy `ozzyl-billing:v11-11-opening-6290e06-20261204`, guarded 20-overlay app-image-only `V11_OPENING_EVIDENCE_IMAGE_RELEASE_PASS` and no-op repeat `V11_OPENING_EVIDENCE_IMAGE_ALREADY_LIVE_PASS`; PG container unchanged, migration ledger 239/239, Storefront 2/2, anonymous Owner denied 401. [Live release and rollback evidence](POS-V11-11-OPENING-BALANCE-EVIDENCE-20261204-BN.md).
- **OPEN:** signed opening documents and authorized exact double-entry/canonical source posting, physical/provider statements and real account-period close.

## ৪.১৯ V11-12 Opening Balance Draft Preflight — ২০২৬-১২-০৪
- Existing Owner Chart of Accounts with ephemeral, nonposting source-to-account mapping; exact poisha totals and explicit unresolved source references, no persistence or approval.
- **VERIFIED_LOCAL:** 16/16 focused tests, 3/3 Chromium chart/draft tests (390px), TypeScript and Vite build PASS. [Implementation and QA](POS-V11-12-OPENING-DRAFT-PREFLIGHT-20261204-BN.md).
- **WEB LIVE VERIFIED:** source `f751f7aa`, guarded image-only deploy `V11_OPENING_DRAFT_IMAGE_RELEASE_PASS`, repeat no-op PASS, 239/239 ledger, healthy app and unchanged PostgreSQL, Storefront and anonymous Owner denial PASS. Android QA v22 debug build PASS, not Play release. [Release evidence](POS-V11-12-OPENING-DRAFT-PREFLIGHT-20261204-BN.md).
- **OPEN:** persistent tenant-scoped draft, authentic evidence reconciliation, balanced opening journal, fiscal lock and GL reports.

## ৫. Acceptance and evidence tracking
For each task use status OPEN / DISCOVERY / IN_PROGRESS / VERIFIED_LOCAL / MERGED / LIVE_VERIFIED / BLOCKED / DEFERRED. Do not equate merged with live. Capture:
- Existing paths/routes/schema/tests to reuse; actual gap vs historical document.
- Scope, priority, owner, base SHA, tested SHA, exact affected tests + results; SKIP rationale per risk-based QA.
- Tenant/role/device/settings coverage; immutable financial/stock/receipt audit and migration checks where applicable.
- Production version, activation and live observation where relevant; source-only, sandbox-only and physical UAT separately labeled.
- Actual blocker, next action and accountable owner. No fabricated scores or release gate evidence. Docs-only: source/link checks, diff review, no DB backup/restore/rebuild/redeploy.

## ৬. Baseline sources and linked repository policies
- [AGENTS](../AGENTS.md)
- [Risk-based QA](QA-RISK-BASED-NO-DUPLICATE-TESTS-20261114-BN.md)
- [Existing retail gap master](73-UNIVERSAL-RETAIL-GAP-MASTER-20261109-BN.md)
- [Previous competitor review](57-20261106-POS-COMPETITOR-UX-GAP-REVIEW-BN.md)
- [Web + Android reuse](mobile/WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md)
- [Engineering guardrails](50-ENGINEERING-GUARDRAILS-BN.md)

এই নথি পুরোনো audit/contract overwrite করে না। Latest source and applicable owner instruction resolve conflicts. Next agents must update this roadmap with evidence instead of restarting implemented modules.
