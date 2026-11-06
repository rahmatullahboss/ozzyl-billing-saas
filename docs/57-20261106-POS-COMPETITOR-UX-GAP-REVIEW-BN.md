# Ozzyl Billing SaaS — UX ও ফিচার তুলনা, ৬ নভেম্বর ২০২৬

**Scope:** বর্তমানে চালু Fastify/React/PostgreSQL Retail Billing; Square POS, Shopify POS এবং Lightspeed Retail-এর প্রকাশিত official feature/help documents-এর সঙ্গে তুলনা। এটি production deployment certification নয়। Source baseline: main `6ef2665` (release `347a69a`); যাচাইকৃত follow-up branch: `fix/retail-safety-cost-20261106`। নথিতে **Implemented**, **Candidate**, **Open gate** আলাদা রাখা হয়েছে।

## বাস্তব চলমান ওয়ার্কফ্লো
- **Fast sale:** পণ্য/ম্যানুয়াল লাইন → গ্রাহকের নাম ও বাংলাদেশি মোবাইল → ঐচ্ছিক ডিসকাউন্ট → পুরো পেমেন্ট → অ্যাটমিক বিল ও স্টক → সেটিংসে নির্ধারিত কাগজে প্রিন্ট। সাধারণ বিক্রয়ে extra modal/approval নেই।
- **Advanced, optional:** একই checkout থেকে বাকি/অগ্রিম ও পরে/আংশিক পণ্য দেওয়া; Owner-এর আলাদা মেমো, কিস্তি, stock reservation/handover, CSV; ordinary full-refund API দিয়ে tracked order reverse করা নিরাপদ নয়।
- **Customer:** shop-scoped নাম/ফোন/ঠিকানা, search/create, history, bill snapshot, owner archive/restore; cashier cross-shop history বা owner-only cost দেখতে পারে না।
- **Products:** নাম/SKU, **একই ফর্মে ঐচ্ছিক category + owner-only cost + বিক্রয়মূল্য + প্রাথমিক স্টক**; category পূর্বের পৃথক management page-এও সম্পাদনাযোগ্য। Current change নতুন table, worker, ledger বা migration যোগ করে না; 024 migration finance counter protection-এর জন্য আলাদা।
- **Staff & invoice:** আমন্ত্রণ/রিভোক/রিঅ্যাক্টিভেট, A4/A5/POS58/POS80 সেভ করা ডিজাইন, refund evidence, owner reports, mobile checkout।

## Official-product benchmark (published capability, not an exact UX screenshot comparison)

| বিষয় | Square | Shopify POS | Lightspeed Retail | Ozzyl gap/decision |
|---|---|---|---|---|
| গ্রাহক প্রোফাইল | Purchase summary, notes, repeat visit, duplicate review/merge | Contact, purchase history, preferences, POS add/search | Customer profile, groups, history | **Implemented:** simple identity/history. **Candidate P1:** compact customer history summary + safe duplicate review; destructive auto-merge নয় |
| Checkout customer capture | At sale / later, profile from interactions | POS can recommend or require information | Customer may be linked to sale/deposit | **Implemented:** currently name+phone mandatory on new bills. **Review P1:** owner setting for receipt/contact requirements; changing mandatory capture needs policy/QA approval |
| Advance/partial collection | Invoice/account features | Multiple/partial payments | Deposits, layaway/special orders | **Implemented:** optional tracked memo, money/delivery events independently; **P0:** refund/credit reversal must remain blocked until exact reconciliation |
| Delivery/reservation | Order/delivery workflows | Order management | Layaway reservation and pickup | **Implemented:** reserved and on-hand separated, partial handovers; **Candidate P1:** due/delivery quick filters and overdue action list |
| Catalog & cost | Product/cost/inventory features | Product inventory and retail analytics | Cost/inventory/reporting | **Improved in this change:** optional owner cost beside selling price and initial stock; do not infer profit from latest cost |
| Reports/export | Customer purchase/activity | Segmented profile and purchase history | Inventory, payment and export | **Implemented:** CSV orders/sales, owner KPIs. **Open:** refund-date cash-flow, actual COGS, event-date reconciliation |
| Print | Printed/digital receipts | POS digital receipts | Printed/email/SMS receipts | **Implemented:** multi-paper saved templates. **Open:** physical 58/80mm Bengali font, cutter and A5 margins UAT |

### Primary source references
- Square Customer Directory: https://squareup.com/help/us/en/article/5498-manage-your-customer-directory-online
- Square profile details, duplicate suggestions and merging: https://squareup.com/help/us/en/article/8401-edit-merge-or-delete-customer-profiles
- Shopify POS customer management: https://help.shopify.com/en/manual/sell-in-person/shopify-pos/customer-management
- Shopify POS customer profiles: https://help.shopify.com/en/manual/sell-in-person/shopify-pos/customer-management/create-customer-profile
- Lightspeed deposits: https://retail-support.lightspeedhq.com/hc/en-us/articles/229129228-Managing-deposits
- Lightspeed layaways: https://retail-support.lightspeedhq.com/hc/en-us/articles/228842087-Creating-a-layaway
- Lightspeed Retail capabilities: https://www.lightspeedhq.com/pos/retail/features/

## Prioritized backlog — শুধু প্রমাণিত প্রয়োজন হলে

| Priority | Target | Acceptance / নিরাপত্তা শর্ত | Scope |
|---|---|---|---|
| P0 | Tracked-order refund guard ও historical event receipt | Ordinary refund tracked memo-তে 409; refundAllowed false; receipt event-date balance stable; voided order never active due; tax-on tracked sales blocked until supported | এই branch-এ implement + isolated tests |
| P0 | Product Entry cost directly | Owner can enter/edit/clear cost alongside selling price, existing cost preserved by older API callers; cashier JSON excludes; audit event + DB atomicity; no new migration | এই branch-এ implement + isolated tests |
| P0 (release) | Fresh encrypted production backup/restore + current image & app health | Fresh R2 checksum, isolated restored DB & existing media, preflight and rollback; app-only deploy; live tenant 401/403 checks | Gate pending for **new** commit; old release `347a69a` certified separately |
| P1 | Customer detail compact tabs: Summary / Orders / Due | Mobile drawer scroll without repeated header; due accurately excludes voided; shop-owner-only detail; infinite history not rendered in one payload | Future UI/API bounded feature |
| P1 | Due & delivery quick chips | Server-filtered 25/page and independent finance/physical status, no cross-tenant leakage or wrong due | Implemented in source: All/Due/Delivery/Overdue/Completed; other granular filters remain optional |
| P1 | Catalog entry with category inline | Owner selects active same-shop category when adding/editing product; atomic one-request save with cost/price/stock; existing clients preserve assignment | Implemented in source, isolated PostgreSQL + Chrome QA PASS; live pending |
| P1 | Reports: sale issuance vs payment-day collections vs refund-date record | Date timezone, historical cash movement, partial payments and void tests; never label sales as cash-in-hand or refund record as bank reversal | Finance F4 partial implementation in source; live pending |
| P1 | Device print and p95 latency UAT | Real POS58/POS80 printer, A5 margins, Bengali text/cutter; p95 measured on representative data | Human/production acceptance |
| P1 | Backup alerts & recovery | Approved notification destination, restore nonempty media archive and realistic RTO/RPO | F2 |
| P2 | Owner-controlled CSV customer export/import | Idempotent same-shop phone dedupe; validation preview, permissions, privacy, rate limits; no automatic destructive merge | Later |
| P2 | Optional notes & customer tags | Minimal structured notes, access control, no marketing consent inference, no unnecessary personal data | Later if requested |
| P2 | DB robustness | F3, F5–F9 per engineering register; bounded waits/retries, exact aggregates, roles/grants and module boundaries | Separate evidence-led changes |

## Explicit do-not-build
No second ledger, queues/Workers, Hono, warehouse/supplier purchase module, automatic payment gateway, offline ledger, full accounting, loyalty or large CRM merely to match competitors. Keep ordinary billing fast and optional credit workflow behind a secondary action. Square/Shopify/Lightspeed capabilities are benchmark references, not a mandate to copy their scale or prices.

## Evidence and release separation
- Current feature branch: safety hotfix plus optional owner cost, no SQL migration.
- `npx tsx --test tests/retail-catalog.test.ts`: PASS, owner create/edit/cost privacy/audit/older PATCH.
- Isolated tracked-order acceptance: 98 PASS, 4 env-gated SKIP, 6 Chrome PASS; isolated DB migration twice, restore PASS.
- Isolated focused product acceptance: 1 catalog DB PASS, Chrome catalog/print PASS, migration twice/restore PASS.
- Shared canonical local QA DB currently has `handover_read` grant drift. Do not interpret that shared database's browser failure as proof of production regression; require isolated QA or independently repaired grants.
- Production deployment of this newer branch, physical printer UAT, live p95 and real nonempty media backup are **not certified** by this document.
