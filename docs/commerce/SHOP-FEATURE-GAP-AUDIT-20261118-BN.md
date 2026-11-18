# Ozzyl Billing — ১৩টি চাহিদার বাস্তব Feature Gap Audit

**তারিখ:** ১৮ নভেম্বর ২০২৬  
**Baseline:** `integration/a00-commerce-latest-parent-20261117` — `79e466679c55d535abfff8b0d7ecae5fe774cf93`  
**Scope:** Shop / Core POS (Fastify + PostgreSQL + React/Vite + Capacitor), Guest Invoice Maker আলাদা product surface।  
**উদ্দেশ্য:** ব্যবহারকারীর দেওয়া ১৩টি পয়েন্টের সঙ্গে code-backed capability মিলিয়ে *পাওয়া যায়*, *আংশিক*, *অনুপস্থিত/অপ্রমাণিত* পার্থক্য করা। এটি production certification নয়।

## Feature Matrix

| ID | ব্যবহারকারীর চাহিদা | বর্তমান পর্যবেক্ষণ | Gap / release evidence | অগ্রাধিকার |
|---|---|---|---|---|
| F01 | কাস্টমারের বাকির খাতা ও পাওনা | **আছে, full release QA বাকি** — credit/due invoice, collection ও customer order history | পুরোনো/আংশিক delivery/return/refund-এর সঙ্গে per-customer balance reconciliation exact PG18 QA | P1 |
| F02 | দৈনিক আয়-ব্যয় ও লাভ-লোকসান | **আংশিক** — sales/expense/verified gross margin আলাদা; audited net profit **নেই** | `src/retail/ri06-daily-monthly-service.ts`-এ `auditedNetProfit:false`, `netProfitMinor:null`; Expense Management-এ actual expenses আছে | P0 |
| F03 | পণ্য ক্রয়-বিক্রয় ও স্টক | **আছে, multi-location অসম্পূর্ণ** — single-shop purchase, GRN, stock, scan, return | G16 actual branch stock writers/transfer/checkout cutover, physical reservation provenance বাকি | P0/Agent G16 |
| F04 | সরবরাহকারীর দেনা-পাওনা | **আছে, reconciliation QA বাকি** — supplier payable/payment/return allocations | `src/retail/purchase-routes.ts`; supplier return physical WAC/credit vs cash vs actual AP audit বাকি | P1 + RI |
| F05 | Customer ও Supplier Profile | **আছে** — Customer Management ও Supplier purchase workflows | Duplicate merge, historical ledger cross-shop 403, search & export regression যাচাই | P2 |
| F06 | Digital invoice ও Money Receipt | **আছে** — POS58/POS80, A4/A5, public customer invoice, guest invoice maker | Physical Bluetooth/USB print, barcode, Android receipts & cancellation parity এখনও sign-off বাকি | P1 |
| F07 | দৈনিক, সাপ্তাহিক, মাসিক, বার্ষিক Report | **আংশিক** — date-filtered expense/sales, RI06 দৈনিক/মাসিক verified gross-margin; weekly/yearly unified P&L নেই | `web/ExpenseManagement.tsx` custom date + 30-day preset; `src/retail/ri06-daily-monthly-service.ts` 180-day bounded partial source | P1 |
| F08 | Automatic accounting/Profit-Loss | **অপ্রমাণিত, full audited P&L নেই** | COGS/physical return/expense/settlement source separation unresolved. Historical UNKNOWN cost **0 হিসেবে ধরা যাবে না** | P0/RI + Finance |
| F09 | ৬–৭ ভাষা | **নেই** — Core UI type is `bn | en` | `web/i18n.tsx` contains Bangla/English only; add language packs, receipt glyph/RTL and coverage QA, do not promise now | P2/major |
| F10 | Multi-currency | **Core POS-এ নেই** — Core sales BDT; Guest Invoice Maker-এ BDT/USD/EUR/GBP আছে | `src/money.ts`, `web/GuestInvoiceMaker.tsx`. Guest utility multi-currency is NOT tenant ledger FX/settlement | P2/major |
| F11 | Online + Offline | **আংশিক** — G15 safe offline draft only, **offline financial posting নেই** | `web/commerce/g15-offline-store.ts`, `g15-draft-sync.ts` disallow stock/payment/offline-sale mutations | P0/major, separate approval |
| F12 | Secure Storage + Cloud Backup | **আছে, full release proof বাকি** — auth/RLS, backup scripts, encrypted restore preflights | `scripts/verify-production-copy-consent060-preflight.mjs`; real site-by-site encrypted database **and media** restoration/failback evidence required | P0/release |
| F13 | Modern/mobile-friendly UI | **আছে, physical acceptance বাকি** — responsive Web and Capacitor Android, printer templates | Chrome/Emulator QA is not real Bluetooth printer + scanner device acceptance; small-screen contrast/large-cart regression | P1 |

## Critical truth in the UI

- **Verified Gross Margin != Audited Net Profit.** Unknown historical costs, returns, tax, discounts and supplier AP must not be synthesized into a false net number.
- **Offline Draft != Offline Sale.** G15 never authorizes payment/stock writes without online revalidation.
- **Guest Invoice currency support != Core POS multicurrency.** Do not silently switch BDT ledgers.
- **A passing disposable migration != authorized production cutover.** G10 candidate 102/103 remain unregistered; G16/RI writers and migration authority are separate P0 projects.
- **Report preset != complete period profit.** Date filters only scope the read-only report; source completeness and time basis remain server-authoritative.

## Verification references in this baseline

- Customer: `web/CustomerManagement.tsx`; credit/returns: `src/order-delivery-repository.ts`.
- Purchases/AP: `src/retail/purchase-routes.ts`; expenses: `web/ExpenseManagement.tsx`.
- Verified gross margin: `src/retail/ri06-verified-gross-margin.ts`, `src/retail/ri06-daily-monthly-service.ts`.
- Language: `web/i18n.tsx`; core money: `src/money.ts`.
- Guest invoice: `web/GuestInvoiceMaker.tsx`; offline draft: `web/commerce/g15-offline-store.ts`.
- Backup/restore: `scripts/verify-production-copy-consent060-preflight.mjs`; image/receipt: `web/InvoiceTemplates.tsx`, `web/thermal-receipt.ts`.

## Independent verification limitations

This is a **source-level gap register**: individual existence is supported by code paths, not a statement that every workflow was end-to-end tested on production devices. Before any status changes to COMPLETE, attach exact source SHA, positive/negative case results and authorized acceptance evidence. Use `docs/commerce/SHOP-FEATURE-GAP-IMPLEMENTATION-20261118-BN.md` for ownership and exit gates.

**No production migration, flag activation, online provider or financial write authorized by this audit.**
