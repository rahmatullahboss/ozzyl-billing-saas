# Ozzyl Billing — এক দোকানে Billing-only MVP পাইলট

**অবস্থা:** Pilot deployment package এবং isolated synthetic smoke test। বাস্তব দোকানে deployment এখনও হয়নি। এটি NexoPOS থেকে সম্পূর্ণ আলাদা।

## প্রথম ভার্সন: যা থাকবে
মালিকের verified-email login, কর্মচারী invite, পণ্যের নাম/পরিমাণ/দাম লিখে fully-paid bill, browser receipt print/reprint, নিজের আজকের Cashier হিসাব, Owner সব বিল/রিপোর্ট/CSV, duplicate-safe POST ও Owner-authorized bill void। Subscription renewal শুধু manual admin control।

**যা করা হবে না:** MFA, Inventory, Product Catalog, Stock, Purchase, Supplier, Expense, Profit, Customer Due, automatic payment gateway, native printer driver, multi-branch, advanced analytics।

## এখন সরাসরি দোকানে দেয়ার আগে চারটি বাস্তব কাজ
1. দোকানের জন্য একটি HTTPS ঠিকানা নির্ধারণ; Cloudflare Tunnel বা উপযুক্ত reverse proxy থেকে সার্ভারের 127.0.0.1:8788-এ ট্রাফিক যাবে। অন্যের কাছে 8788/5432 পোর্ট খুলবেন না।
2. নতুন Pilot database ও secrets; পুরোনো ozzyl-billing-local-এর synthetic QA ডাটা মিশানো যাবে না।
3. 80mm বাস্তব thermal printer দিয়ে বাংলা রসিদ, total, পুনঃপ্রিন্ট, কাটিং ও ধারাবাহিক ২০টি বিল যাচাই। এটি browser print dialog; silent print নয়।
4. প্রতিদিন encrypted backup, অন্য storage-এ কপি এবং restore পরীক্ষা। শুধু Docker volume-কে backup ধরা যাবে না।

## Pilot Host
একটি সব সময় চালু থাকা server/computer (Docker Engine + Compose, Node.js 22+, disk, UPS) যথেষ্ট। PostgreSQL container host-এ expose করা হয় না। App container loopback-only 127.0.0.1:8788। Server-এর অন্য POS/HMS প্রজেক্ট, network ও database অপরিবর্তিত থাকবে।

## কনফিগারেশন
Project root-এ pilot.env.template দেখে আলাদা .env.pilot তৈরি করুন। এটি Git ignored; chmod 600 .env.pilot দিন। এগুলো বাস্তব secret রাখতে হবে:
- PILOT_DB_OWNER_PASSWORD — আলাদা শক্তিশালী URL-safe random string
- PILOT_DB_APP_PASSWORD — আরেকটি আলাদা URL-safe random string
- PILOT_BACKUP_KEY_B64 — 32-byte Base64 random key, offsite-এ ভিন্ন নিরাপদ জায়গায় রাখুন
- PILOT_APP_ORIGIN — বাস্তব HTTPS URL; উদাহরণ https://billing.yourdomain.example
- RESEND_API_KEY — server-side; never Git or frontend
- RESEND_FROM — verified domain-এর sender
- PILOT_OWNER_EMAILS — শুধু দোকান মালিকের অনুমোদিত ঠিকানা, একাধিক হলে comma-separated
- ENABLE_PILOT_SIGNUP=true — শুধু প্রথম দোকান register পর্যন্ত; পরে false
- PILOT_DOCKER_SUBNET — host-এর অন্য subnet-এর সঙ্গে overlap হবে না, default 10.253.190.0/24 (এই server-এ অনেক Docker network থাকায় explicit subnet দরকার হয়েছে)

PostgreSQL connection URL ব্যবহার করছে বলে password-এ URL special character না রেখে hex/alphanumeric ব্যবহার করুন। Actual Resend key অথবা user password কখনো chat/GitHub-এ পাঠাবেন না।

## দ্রুত Setup
প্রকৃত HTTPS ঠিকানা, আলাদা গোপন credentials ও .env.pilot প্রস্তুত হলে, project directory থেকে bash scripts/pilot-setup.sh চালালে নিচের build → database → migrate → app → readiness ধাপগুলো একসঙ্গে চলবে। কোনো পোর্ট Public Internet-এ খোলা হবে না।

## Host shell commands (project directory থেকে)
১. Docker image build:

    docker compose --env-file .env.pilot -f compose.pilot.yml build app

২. নতুন PostgreSQL volume/container:

    docker compose --env-file .env.pilot -f compose.pilot.yml up -d postgres

৩. Schema migration (একবারের controlled setup; DB owner credential application-এ যাবে না):

    docker compose --env-file .env.pilot -f compose.pilot.yml --profile setup run --rm migrate

৪. App:

    docker compose --env-file .env.pilot -f compose.pilot.yml up -d app

৫. Server-local health check:

    curl -fsS http://127.0.0.1:8788/api/ready

Expected: {"ok":true}. একই পোর্টে React page-ও serve হবে। চাইলে read-only local smoke: npm run pilot:smoke। একটি HTTPS reverse proxy/Tunnel যুক্ত না করা পর্যন্ত বাইরের দোকানের মেশিনে চালু করবেন না।

## প্রথম দোকান ও কর্মচারী
- HTTPS address ঠিক হওয়ার পরে ENABLE_PILOT_SIGNUP=true এবং PILOT_OWNER_EMAILS-এ আসল মালিকের ইমেইল দিয়ে app recreate করুন।
- মালিক ওই email দিয়ে signup → Resend verification link → login করবেন। Allowed list-এর বাইরে signup server-side denied। পরে ENABLE_PILOT_SIGNUP=false হলে UI থেকেও নতুন দোকান খোলার বাটন লুকাবে।
- এরপর ENABLE_PILOT_SIGNUP=false করুন, app recreate করুন। নতুন দোকান খোলার self-registration বন্ধ থাকবে।
- Owner Staff পেজ থেকে Cashier invite করবেন। কর্মচারী নিজের email link থেকে password ঠিক করবেন; মালিক কর্মচারীর password জানবেন না।

## ১ দোকানের Acceptance Test (সঠিক Printer সহ)
- Owner ও Cashier আলাদা login।
- ১০টি demo bill, তারপর ২০টি একটানা printer test; একই bill retry করলে duplicate না হওয়া।
- ক্যাশিয়ার শুধু নিজের আজকের হিসাব দেখবে, Owner সব রিপোর্ট দেখবেন; অন্য দোকানের API access blocked।
- Invoice number, BDT amount, 80mm Bangla receipt, reprint ও Owner void status ঠিক আছে।
- পরীক্ষার সংখ্যা Owner dashboard-এ প্রত্যাশিত হিসাবের সঙ্গে মিলেছে।
- টেস্টের আগে fresh pilot DB ব্যবহার করুন যাতে fake invoice বাস্তব বিক্রির সঙ্গে মিশে না যায়; posted invoice মুছবেন না।
- কোনো বাস্তব গ্রাহকের তথ্য synthetic QA/test DB-তে দেবেন না।

## Backup ও Recovery — host থেকে, real transaction শুরুর আগে
Node.js 22+ এবং Docker CLI থাকলে:

    node --env-file=.env.pilot scripts/pilot-backup.mjs

এটি backups/pilot ফোল্ডারে AES-256-GCM encrypted PostgreSQL custom-format dump তৈরি করে; file mode 600। Key আলাদা সুরক্ষিত জায়গায় রাখতে হবে। প্রতিদিন encrypted ফাইলটি আলাদা ডিভাইস অথবা অফসাইটে কপি করতে হবে।

ফাইলের পূর্ণ path নিয়ে নতুন অস্থায়ী network-isolated PostgreSQL 18-এ actual restore পরীক্ষা:

    node --env-file=.env.pilot scripts/pilot-restore-check.mjs backups/pilot/YOUR-BACKUP.pgc.gcm

Restore checker কোনো live database overwrite করে না। বড় backup হলে এর 256 MiB সীমা আছে—বড় pilot হলে streaming restore পরিকল্পনা বদলাতে হবে। Local backup/restore PASS মানেই offsite কপি নিশ্চিত নয়; offsite কপি আলাদাভাবে নিশ্চিত করুন।

## Operational Notes
- Print ব্যর্থ হলেও bill পুনরায় POST না করে আগের invoice থেকে reprint।
- ইন্টারনেট বিচ্ছিন্ন হলে online Billing চলবে না; offline-first MVP-তে নেই।
- Manual mobile/bank payment mode নিজে থেকে payment gateway confirmation নয়।
- Owner void করে accounting status বদলায়; এটি বাস্তব cash refund execute করে না।
- GitHub হলো code backup, database backup নয়; GitHub Actions disabled।
- NBR VAT-compliant fiscal invoice যেসব ব্যবসায় বাধ্যতামূলক, সেগুলোর ক্ষেত্রে এই generic receipt যথেষ্ট নাও হতে পারে।

## Release Decision
শুধু build + automated test PASS হলো **Pilot Candidate**। HTTPS domain, actual printer UAT, encrypted offsite copy এবং পরীক্ষামূলক হিসাব মিলিয়ে দেখার পর **একটি দোকানে supervised pilot** শুরু করতে হবে। Large-scale public SaaS বা production-ready দাবি করা যাবে না।
