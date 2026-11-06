# Ozzyl Billing SaaS — আর্কিটেকচার ও ডেটাবেস রিভিউ

তারিখ: ৬ নভেম্বর ২০২৬, Asia/Dhaka।

> **Historical review snapshot, not a fix certification.** Read [Engineering guardrails](50-ENGINEERING-GUARDRAILS-BN.md) for mandatory future-work rules and the open F1–F9 acceptance checklist. Findings stay OPEN until a later implementation records its SHA and fresh evidence.

## সিদ্ধান্ত

Fastify + React/Vite + PostgreSQL-ভিত্তিক modular monolith এই প্রোজেক্টের বর্তমান কাজের জন্য যুক্তিসংগত। নতুন framework, microservices বা database-per-shop-এ যাওয়ার প্রয়োজন এই রিভিউতে পাওয়া যায়নি। Tenant-scoped composite FK, exact money, atomic checkout, immutable payment/stock evidence ও idempotency ভালো ভিত্তি দিয়েছে। তবে production reliability এবং বড় পরিসরে ব্যবহারের নিশ্চয়তা দেওয়ার আগে migration tracking, recovery verification, report snapshots এবং transaction guardrails শক্ত করা প্রয়োজন।

এটি source/schema review; production DB বা deployment certification নয়। নিচের finding-গুলোতে নিশ্চিত কোডের আচরণ, তার সম্ভাব্য প্রভাব এবং নকশার সীমাবদ্ধতা পৃথক করা হয়েছে।

## কোন সংস্করণ দেখা হয়েছে

- মূল `/data/pos/ozzyl-billing-saas` checkout পুরোনো `feat/hono-cloudflare-native`, commit `8cab652`-এ আছে। এটিকে বর্তমান production architecture ধরা হয়নি।
- চূড়ান্ত রিভিউ: local `main`, commit `0a1361f63d5cd15f6acad6ab1250d3fe082683e0`। এর checkout: `/data/pos/ozzyl-billing-stock-main-final`।
- এই সংস্করণে billing, catalog/optional stock, expense, retail refund/analytics এবং Google identity আছে। Tax activation production-এ বন্ধ। Credit sale/partial collection/delivery-এর contract আছে, implementation বর্তমান main-এ নেই।
- Live schema, live DB role, cron, traffic, backup freshness এবং deployed image SHA যাচাই করা হয়নি। অন্য integration branch-গুলোর কাজ main-এর implemented feature হিসেবে গণ্য করা হয়নি।
- বিদ্যমান source, production, local DB বা অন্যদের পরিবর্তন সম্পাদনা করা হয়নি। এই রিপোর্টের মূল snapshot এখন repository-তেও সংরক্ষিত।

## বাস্তব আর্কিটেকচার

```mermaid
flowchart TD
  B[Browser: React / Vite] --> C[Cloudflare HTTPS / Tunnel]
  C --> A[Fastify API + static frontend]
  A --> I[Identity / Membership / Owner-Cashier / Subscription]
  I --> D[Billing / Stock / Expense / Refund services]
  D --> P[(Shared PostgreSQL)]
  A --> E[Resend transactional email]
  A --> M[Private product image directory]
  P --> K[Encrypted logical backup]
  M --> K
  K --> R[Private R2 backup + restore checks]
```

Compose-এ app, PostgreSQL ও tunnel একই deployment-এর অংশ। তাই এটি distributed/high-availability system নয়। Product media-এর জন্য পৃথক overlay ও durable directory প্রয়োজন; base Compose একা সেটি configure করে না।

### ডেটার প্রধান ভাগ

| অংশ | প্রধান টেবিল | মূল্যায়ন |
|---|---|---|
| পরিচয় | users, sessions, identity_tokens, google_identities, google_auth_nonces | Hash করা token, server session, single-use link আছে |
| SaaS control | shops, memberships, platform_admins/settings ও audit tables | Business role ও platform role পৃথক; shared app role ব্যবহৃত |
| Billing | invoices, invoice_lines, invoice_payments, invoice_sequences, idempotency_keys, audit_events | Atomic posting; invoice number shop-unique |
| Catalog/stock | catalog_products/categories, stock_movements | Optional tracking; sorted product locks; immutable movement evidence |
| Expense | expense_categories, expenses, expense_payments | Owner-only; payment overrun ও paid expense void API-তে আটকানো |
| Refund/tax | refund_records, shop_tax_policies, invoice_tax_snapshots | Refund এক invoice-এ একবার; tax snapshot immutable, activation QA-only |
| Media | product_media, product_media_events | Private files, metadata RLS, checksum ও safe image normalization |

SQL migration-গুলোতে ৩০টি table definition আছে; ১৬টি পৃথক table-এ forced RLS আছে। এটি source inventory, live DB inventory নয়। সব control table-এ RLS থাকার দাবি করা হচ্ছে না।

## ভালো সিদ্ধান্ত ও বাস্তব সুরক্ষা

1. `src/money.ts` quantity-কে exact thousandths এবং money-কে integer poisha ধরে BigInt-এ হিসাব করে। Checkout-এ প্রতিটি invoice-এর safe-integer সীমা যাচাই আছে।
2. `src/app.ts:909` থেকে একই transaction-এ idempotency, sequence, invoice, lines, stock, payments ও audit লেখা হয়। মাঝপথে ব্যর্থ হলে financial write rollback হয়।
3. `src/db.ts:10` transaction-local tenant context বসায়। Pool-এ tenant context স্থায়ীভাবে রেখে দেওয়ার সাধারণ ভুল নেই। RLS app-side authorization-এর অতিরিক্ত প্রতিরক্ষা; authenticated cashier-এর নিজস্ব বিলের সীমা API enforce করে।
4. Invoice-line/payment/catalog/expense/refund সম্পর্কের বেশিরভাগ FK-তে `shop_id` আছে; অন্য দোকানের invoice বা product জুড়ে যাওয়ার বিরুদ্ধে DB স্তরে প্রতিরক্ষা আছে।
5. `src/stock.ts:30` product ID sort করে lock নেয়। Negative stock আটকানো হয়; void/refund মূল SALE movement ধরে stock ফেরত দেয়।
6. `src/retail/refund-repository.ts:91` invoice lock নেয়, full-paid ও payment history যাচাই করে এবং unique refund record লেখে। External bank/mobile reversal হওয়ার মিথ্যা দাবি করে না।
7. Monetary invoice fields এবং payment/audit/stock movement-এর update/delete privilege সীমিত। পুরোনো invoice amount বদলে history লুকানোর সাধারণ API নেই।
8. CSV export owner-only; CSV formula injection-এর unit checks আছে।

## অগ্রাধিকারভিত্তিক finding

P1 = reliability/release process-এ উচ্চ অগ্রাধিকার; P2 = পরবর্তী hardening। এগুলো vulnerability severity নয়।

### F1 — P1: Migration runner-এর স্থায়ী version history নেই

**প্রমাণ:** `src/migrate.ts:15–23` প্রতিবার পুরো SQL list চালায়; applied migration/checksum table বা migration-specific advisory lock নেই। `sql/001_init.sql:94` প্রতিবার table grants revoke করে এবং পরবর্তী script-গুলো পুনরায় grant দেয়। `migrate.ts:16–20`-তে migration 007 বাদ দেওয়ার বিশেষ exception ইতিমধ্যে প্রয়োজন হয়েছে।

**প্রভাব:** নতুন release পুরোনো schema transformation-গুলো আবার চালায়। একাধিক migrator পাশাপাশি চলা, পুরোনো script-এর পরিবর্তন বা ভবিষ্যৎ constraint widening-এ upgrade ভঙ্গুর হয়। বর্তমান migration ভাঙে—এমন দাবি করছি না; main-এ 013/015 পুনরায় চালানোর বিশেষ সুরক্ষাও আছে।

**সুপারিশ:** `schema_migrations(version, checksum, applied_at)`; এক migrator-এর advisory lock; কেবল pending migration; আগের SQL immutable; explicit lock/statement timeout; production-copy upgrade rehearsal। পুরোনো installation-এর জন্য প্রথমে baseline নির্ধারণ করতে হবে।

### F2 — P1: Production restore gate পূর্ণ application recovery যাচাই করে না

**প্রমাণ:** `scripts/pilot-restore-check.mjs:39` `--no-owner --no-acl` দিয়ে restore করে। `:45–48` সর্বোচ্চ ৯টি RLS table পরীক্ষা করে; বর্তমান source-এ ১৬টি আছে। Stock movements, retail categories, media metadata/events, refunds ও tax-এর RLS ওই তালিকায় নেই। Invoice/payment/shop count শুধু print হয়; মূল archive-এর expected fingerprint-এর সঙ্গে compare হয় না। Expense balance reconciliation আছে।

**প্রভাব:** Archive restore ও কিছু integrity check PASS হলেও restored app role, তার grants, cross-tenant access, stock/refund history এবং API চালু হওয়ার নিশ্চয়তা নেই। PostgreSQL superuser-এর query দিয়ে app-role RLS আচরণ প্রমাণ হয় না।

**সুপারিশ:** disposable restore-এ documented role bootstrap + required migration; বাস্তব `ozzyl_app` দিয়ে দুই synthetic tenant-এর positive/negative probes; ১৬টি RLS table; invoice/payment/discount/refund/stock/counter reconciliation; app login ও receipt smoke। Development-এর বিস্তৃত restore verification-কে production gate-এর সঙ্গে একই checklist-এ আনতে হবে।

### F3 — P2: একই report response ভিন্ন snapshot মেশাতে পারে

**প্রমাণ:** `src/db.ts:9` সাধারণ `BEGIN`। `src/app.ts:989–1009` report list, total, cashier, payment ও daily summary আলাদা SELECT। Expense ও retail analytics-ও কয়েকটি SELECT চালায়। PostgreSQL-এর default Read Committed-এ প্রতিটি statement নতুন snapshot নিতে পারে।

**উদাহরণ:** list পড়ার পরে অন্য request একটি bill void করল। পরের total সেই void দেখল; প্রথম list এখনও POSTED দেখাতে পারে। একই response-এর অংশগুলো আর reconcile করবে না। এটি concurrency-তে সম্ভব; এই সেশনে বাস্তব DB দিয়ে reproduce করা হয়নি।

**সুপারিশ:** read-only report transaction-এ `REPEATABLE READ READ ONLY`, অথবা এক statement-এ একই snapshot থেকে summary। সব write transaction-কে নির্বিচারে Serializable করার প্রয়োজন নেই।

### F4 — P2: Refund-এর event date আর original sale date আলাদা reporting contract প্রয়োজন

**প্রমাণ:** `src/app.ts:994` invoice-এর `created_at` ও বর্তমান status দিয়ে refund amount গণনা করে। `:1002` original payment শুধু POSTED invoice থেকে নেয়। `refund_records.recorded_at` ও refund method report-এর period grouping-এ ব্যবহৃত হয় না।

**উদাহরণ:** গতকালের CASH sale আজ MANUAL_BANK-এ full refund record করলে গতকালের net sale বদলাবে, কিন্তু আজকের refund outflow আলাদা event হিসেবে এই report-এ পাওয়া যাবে না।

**মূল্যায়ন:** বর্তমান report-কে original sale-period-এর current net sales ধরা হলে এটি একটি বৈধ সীমিত সংজ্ঞা। এটিকে দৈনিক cash collection বা cash balance হিসেবে ব্যবহার করলে ভুল অর্থ দাঁড়াবে।

**সুপারিশ:** gross/net sale, collection এবং refund event আলাদা metric; collection/refund date ও method ধরে report। পরের credit-sale/due feature-এ এটি আবশ্যক। `docs/44-CREDIT-SALES-DELIVERY-MASTER-CONTRACT-BN.md`-ও এই পৃথকতার কথা বলেছে।

### F5 — P2: কিছু financial invariant কেবল API code-এ আছে

**প্রমাণ:** `sql/001_init.sql:24–46` individual money nonnegative হলেও invoice line totals, discount/tax এবং invoice total-এর reconciliation; payment sum বনাম paid amount; fully-paid legacy invoice-এর paid=total—এসব cross-row invariant DB-তে enforce হয় না। Invoice-এর cashier FK কেবল global `users(id)`-তে, membership pair-এ নয়।

**প্রভাব:** বর্তমান checkout API সঠিক মিল পরীক্ষা করে। তবে ভবিষ্যৎ import, maintenance script বা নতুন writer একই নিয়ম এড়িয়ে inconsistent record রাখতে পারে। এটি বর্তমান API দিয়ে mismatch exploit-এর প্রমাণ নয়।

**সুপারিশ:** প্রযোজ্য row CHECK, tenant-membership composite FK এবং deferred reconciliation constraint trigger অথবা একটি নিয়ন্ত্রিত posting boundary। Credit-sale contract-এর সঙ্গে মিলিয়ে করতে হবে; সব invoice-এ অন্ধভাবে paid=total constraint দেওয়া যাবে না। Immutable historical evidence-এ audit/reconciliation job-ও উপকারী।

### F6 — P2: Transaction/pool wait-এর সময়সীমা নির্ধারিত নয়

**প্রমাণ:** `src/db.ts:4` pool max=8, idle timeout আছে; connection acquisition, query/statement, lock এবং idle-in-transaction timeout নেই। `scopedTx` deadlock/serialization error-এ whole-transaction bounded retry করে না।

**প্রভাব:** দীর্ঘ report বা আটকে থাকা lock আটটি connection দখল করে checkout ও readiness-কে অপেক্ষায় রাখতে পারে। বাস্তব throughput বা saturation এই সেশনে মাপা হয়নি।

**সুপারিশ:** acquisition/statement/lock/idle-in-transaction budget, pool error handling, slow-query/pool-wait monitoring; `40001/40P01`-এর উপযুক্ত bounded retry, একই idempotency key রেখে। Checkout ও report-এর আলাদা সময়সীমা বিবেচনা করুন।

### F7 — P2: Aggregate money Number-এ রূপান্তরে precision হারাতে পারে

**প্রমাণ:** `src/app.ts:980,1012–1015` PostgreSQL aggregate string থেকে সরাসরি `Number(...)` হয়। প্রতি invoice safe হলেও অনেক invoice-এর sum safe range ছাড়াতে পারে। Expense repository-তে safe integer guard আছে; retail analytics string ফেরত দেয়—contract একরকম নয়।

**ছোট যাচাই:** `Number('9007199254740993')` হয় `9007199254740992`। এটি JavaScript conversion-এর নিশ্চিত ফল; এমন বাস্তব shop volume পাওয়া গেছে—এ দাবি নয়।

**সুপারিশ:** aggregate money decimal string হিসেবে API-তে পাঠানো ও exact formatting, অথবা সর্বত্র checked conversion। বড় sum-এর test যোগ করুন। বর্তমান সাধারণ ছোট দোকানে এটি তাৎক্ষণিক capacity সমস্যা হওয়ার সম্ভাবনা কম।

### F8 — P2: Tenant defense-এর coverage একরকম নয়

**প্রমাণ:** `sql/001_init.sql:21,98`-এর `invoice_sequences`-এ app role SELECT/INSERT/UPDATE পায়, কিন্তু RLS নেই। Shops/memberships-ও global control access-এর উপর নির্ভর করে। বর্তমান route-গুলো explicit filter ও membership check করে। RLS tenant context নিজেই actor authorization-এর বিকল্প নয়।

**প্রভাব:** Counter query-তে ভবিষ্যতে tenant filter বাদ গেলে DB স্তরে বাধা থাকবে না। Shared identity/platform control tables global হওয়া স্বাভাবিক; তাই সব table-এ একই tenant policy বসানোও সঠিক সমাধান নয়।

**সুপারিশ:** invoice counter-এ tenant RLS; identity/control বনাম tenant business table-এর লিখিত privilege boundary; service-level scoped access; startup/readiness-এ app role non-superuser/NOBYPASSRLS ও expected schema version যাচাই।

### F9 — P2: Module boundary ও schema documentation বাস্তব কোডের পিছনে

**প্রমাণ:** `src/app.ts` ১,০৭১ লাইন—auth, SaaS settings, staff, catalog, billing ও reporting একই module-এ। Expense repository আবার `HttpError` import করে `app.ts` থেকে। `docs/03-DATABASE-TENANCY.md`-এর control/billing schema, plan/subscription tables, currency/timezone fields বর্তমান বাস্তব public schema-এর সঙ্গে এক নয়। README-তে expense deferred লেখা থাকলেও route/schema main-এ আছে।

**প্রভাব:** নতুন contributor ভুল contract ধরতে পারেন; controller ও business logic জড়িয়ে আলাদা পরীক্ষা ও পরিবর্তন কঠিন হয়। Main বনাম archived Hono checkout-এর পার্থক্য review/deploy source নির্বাচনেও বিভ্রান্তি তৈরি করে।

**সুপারিশ:** framework-independent errors/contracts; billing/reporting/identity/subscription module; updated ERD ও source-of-truth capability matrix; deploy-এ commit/schema version দেখানো। বর্তমান monolith রেখেই এটি সম্ভব।

## ডেটাবেস ও scale সম্পর্কে সিদ্ধান্ত

- Shared PostgreSQL + `shop_id` + composite FK + forced RLS বর্তমান SaaS-এর জন্য গ্রহণযোগ্য tenancy model। Database-per-shop এখন প্রয়োজন প্রমাণিত হয়নি।
- Invoice date এবং shop/cashier/date index আছে; নতুন module-এ উপযোগী lookup index-ও আছে। তবে index থাকা মানে বাস্তব scale pass নয়। Representative data-তে `EXPLAIN (ANALYZE, BUFFERS)`, report latency ও simultaneous checkout load মাপতে হবে।
- Shop counter একই দোকানের checkout serializes করে। এটি unique sequential bill number-এর স্বাভাবিক tradeoff; transaction ছোট রাখুন, profiling-এর আগে sequence design বদলাবেন না।
- এক host-এ app+DB থাকায় host failure-এ downtime হবে। Daily logical backup-এর healthy schedule-এ শেষ dump-এর পরে সর্বোচ্চ প্রায় এক দিনের নতুন data হারানোর window থাকে; missed backup-এ আরও বেশি। Code review live PITR/replica আছে কি না প্রমাণ করতে পারে না। কম data-loss target দরকার হলে WAL-based PITR/managed recovery ও স্পষ্ট RPO/RTO দরকার।
- Restore-এ DB archive ২৫৬ MiB, media archive ১২৮ MiB safety cap আছে। Media bytes পুরোনো backup রক্ষায় retain করা হয়। Growth-এর আগে streaming archive/restore, disk alert ও retention/GC policy প্রয়োজন।
- Existing-email staff invitation বর্তমানে 409 ফেরায় (`src/app.ts:591–598`)। Membership model বহু-shop সমর্থন করতে পারলেও invitation flow existing account গ্রহণ করে না। এটি documented product limitation; data corruption নয়।
- Historical receipt-এ line/price snapshot আছে, কিন্তু shop name/address/logo live shop settings থেকে আসে (`src/app.ts:163–174`)। অপরিবর্তিত historical merchant identity দরকার হলে invoice-time branding snapshot নিতে হবে।

## Credit sale / due / delayed delivery-এর জন্য প্রয়োজনীয় boundary

বর্তমান main-এর bill পূর্ণ payment নেয় এবং checkout-এ physical stock কাটে। Contract-only কাজকে implemented হিসেবে ধরা যাবে না। Credit/delivery extension-এ পৃথক রাখতে হবে:

1. Invoice total ও immutable sale lines।
2. Collection events: সময়, actor, method, reference, idempotency।
3. Physical on-hand, reservation ও available quantity।
4. একাধিক delivery/handover events ও per-line delivered quantity।
5. Refund/cancellation policy এবং event-date reports।

একই invoice sequence ও posting boundary ব্যবহার করুন। পুরোনো stock movement-এর `(shop_id,invoice_line_id,kind)` uniqueness এক line-এর একাধিক handover সরাসরি ধরতে পারে না। Contract-এর migration নম্বরও বর্তমান main-এর discount migration 021-এর সঙ্গে পুনর্মিলাতে হবে। নতুন feature branch একত্র করার আগে এই compatibility review প্রয়োজন।

## এই সেশনের যাচাই

- Main `npm run typecheck`: PASS।
- Database ছাড়া সরাসরি চালানো tests: money ৪, CSV ২, print profile ৩, discount arithmetic ১, backup watchdog ৪ — মোট ১৪ PASS।
- Initial broader test invocation-এ `stock.test.ts` ব্যর্থ হয়েছে; পুরো integration suite PASS দাবি করা হচ্ছে না। কয়েকটি integration test disposable-DB guard-এর কারণে skip হতে পারে; file-level PASS-কে DB verification গণ্য করা হয়নি।
- Docker socket access denied; standalone PostgreSQL tools পাওয়া যায়নি। বাস্তব PostgreSQL schema/grants/RLS, concurrent transactions, browser E2E এবং production restore নতুন করে যাচাই হয়নি।
- `tsx` CLI-তেও environment-এর IPC restriction পাওয়া গেছে; pure checks `node --import tsx` দিয়ে সরাসরি চালানো হয়েছে।
- Production secrets/customer data পড়া বা প্রকাশ করা হয়নি। Existing visual-evidence পরিবর্তন review-এর আগে থেকেই ছিল এবং সেগুলো সম্পাদনা করা হয়নি।

## কাজের ক্রম

1. Migration ledger + schema/role readiness এবং পূর্ণ production restore checklist।
2. Report snapshot consistency + sales/collection/refund metric contract।
3. Financial reconciliation, counter RLS ও transaction timeout/retry policy।
4. Module boundary/ERD হালনাগাদ; representative load/query-plan পরীক্ষা।
5. এই ভিত্তির ওপর credit/delivery integration; তারপর নির্ধারিত recovery এবং release gates।

## PostgreSQL-এর প্রাথমিক সূত্র

- [Transaction isolation](https://www.postgresql.org/docs/18/transaction-iso.html): default Read Committed-এর statement snapshot এবং Repeatable Read-এর semantics।
- [Row security policies](https://www.postgresql.org/docs/18/ddl-rowsecurity.html): FORCE RLS, superuser/BYPASSRLS এবং role-dependent enforcement।
- [Continuous archiving/PITR](https://www.postgresql.org/docs/18/continuous-archiving.html): WAL-based recovery ও logical dump-এর সীমা।
