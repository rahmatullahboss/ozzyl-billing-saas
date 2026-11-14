# Ozzyl Billing — ঝুঁকি অনুযায়ী ন্যূনতম QA, পুনরাবৃত্তি নিষিদ্ধ, দ্রুত Release

**Effective:** 14 November 2026. **Owner instruction:** প্রতিবার একই বড় টেস্ট/ব্যাকআপ QA করে development time নষ্ট নয়। শুধু সংশ্লিষ্ট পরিবর্তনের জন্য প্রয়োজনীয় পরীক্ষা, সফল পুরোনো প্রমাণ reuse, তারপর নিরাপদ release। এটি `AGENTS.md`-এর সর্বশেষ বাধ্যতামূলক নির্দেশনা; সব agent এবং A00 মেনে চলবে।

## ১. এক কাজ একবার যাচাই—অপ্রয়োজনীয় repeat নয়

1. **Diff first:** `origin/main`/reviewed A00 base ও exact candidate SHA-এর file diff দেখবে। Changed owners, runtime route, finance/stock/identity/schema/print/native/backup dependency চিহ্নিত করবে। ইতিমধ্যে PASS হওয়া unchanged code-এর full test suite আবার নয়।
2. **Minimal suite:** নিচের risk table থেকে প্রাসঙ্গিক *সবচেয়ে ছোট* test set বেছে নেবে। একসঙ্গে ছয় shard বা বারবার backup/recovery drill by default নিষিদ্ধ। নতুন bug ধরতে ব্যর্থ হলে বা related code বদলালে targeted test বাড়াতে পারবে।
3. **Evidence reuse:** আগের PASS ব্যবহার করা যাবে যখন tested module/tree/SHA, test assumptions, relevant migration checksums, Postgres version বা configuration material change হয়নি। Report-এ previous evidence source SHA, reuse reason এবং current delta/targeted tests লিখতে হবে; পুরোনো result-কে নতুন exact-SHA full regression বলে প্রচার করা যাবে না।
4. **No re-testing theater:** automated QA-এর নামে বারবার disposable PG তৈরি, বিশাল browser matrix, Android build, encrypted backup simulation, restore, synthetic R2 upload বা unneeded clean checkout বানাবে না। Identical PASS আবার চালাতে হলে নির্দিষ্ট change/failure risk লিখতে হবে।
5. **Never skip a new real risk:** changed tenant authorization, RLS, ledger, price, money, stock, reservation, idempotency, payment, migration number, sensitive auth, backup source অথবা release configuration-এর affected tests **অবশ্যই** করবে। PASS count বড় করা উদ্দেশ্য নয়; বাস্তব ঝুঁকি শনাক্ত করাই উদ্দেশ্য।

## ২. Change-to-test decision matrix

| প্রকৃত পরিবর্তন | সাধারণত যথেষ্ট | অপ্রয়োজনীয় |
|---|---|---|
| Docs, translations, comments, non-executable policy | Diff, internal link/source consistency | PG backup/restore, runtime build, emulator, 6-shard regression, live deploy |
| Isolated style/UI/copy | Affected component/small browser smoke; typecheck if TS/JS changed | Full Finance/PG backup suite |
| Barcode/QR/print | Label/scanner round-trip and affected print UI; actual hardware only at relevant hardware release | All payment/security suites if unchanged |
| Narrow API/report/business logic | Affected API contract, negative case, typecheck; small PG test if DB-backed | Whole retail test matrix |
| Money, Finance, settlement, stock, returns, idempotency | Affected atomic PG tests, exact integer amounts, concurrent/idempotent and tenant negative cases | Unrelated Android/browser tests |
| Auth, RBAC, privacy, cross-tenant | Specific denial, session, role, FORCE RLS/least privilege tests | Unrelated receipt rasterization |
| New or changed SQL, manifest, RLS, migration runner | Fresh/disposable PG forward + replay + checksum/namespace and affected RLS/financial integrity; old migration row preservation | Repeated backup-object simulation for each code edit |
| Backup/restore or cron source | Changed source/policy negative tests, explicit cron diff/dry-run, checksum/ACL gates affected; retain previous verified QA of unchanged engine | Re-run every old backup test or create needless new operator |
| Android native or shared WebView changes | Affected native/WebView/smoke and release build only when Android deliverable changed | Full retail regression unless backend shared semantics changed |
| Real live production release | Exact approved source, applicable smoke, health, tenancy/auth/critical path; rollback readiness | Irrelevant unrelated test shards |

## ৩. Backup/recovery trigger — test নয়, release prerequisite আলাদা

- **Ordinary source edit, branch push, docs-only merge বা test change:** **কোনো নতুন production backup বা independent R2 restore চাইবে না**; শুধু existing proof reuse/check।
- **Actual live schema/data migration, material production runtime replacement, sensitive Finance/Auth rollout, scheduled backup/cron change:** আগে real production-এর **current state-এর** উপযোগী encrypted PostgreSQL + private WebP R2 backup, exact checksums, এবং trusted independent restore/recovery proof থাকতে হবে। পূর্বের evidence যদি একই live state, digest, roles, media এবং approved freshness window মেটায়, নতুন করে backup করা লাগবে না। Live state বদলে গেলে বা receipt stale হলে সেই proof আর valid নয়।
- **Repeated backup QA** নিষিদ্ধ, কিন্তু critical pre-release backup/restore gate বাদ দেওয়া যাবে না; এ দুটো ভিন্ন কাজ। Wrong SHA, missing Coupon065 restore role, DB-only backup, incomplete media, missing or forged receipts, modified 080/081 checksum, unreviewed cron, CI guard বা unknown PostgreSQL state => HOLD। CI=true থাকলে operator-only scripts চালাতে গিয়ে flag disable করো না।
- **Partial release**: blocker যদি শুধু Smart Pack 081 production schema-তে থাকে, নিরাপদ docs/policy/source branch কাজ চালানো যাবে। কিন্তু unverified migration/app deploy production-এ push নয়। Feature-flag ON করা আলাদা authorization।
- Backup issue যদি ইতিমধ্যে owner/agent fixed করে ও valid real recovery evidence থাকে, সেটি পুনর্ব্যবহার করবে; একই কাজ পুনরায় বাস্তবায়ন বা অপ্রয়োজনীয় synthetic QA চালাবে না।

## ৪. প্রতিটি কাজের সংক্ষিপ্ত report format

- Baseline SHA → candidate/integration SHA, touched files, user-visible change।
- Risk: `docs | UI | API | financial | auth | schema | backup | deployment`।
- Tests **run now** (targeted PASS/FAIL/SKIP) ও tests **reused** (source SHA, unchanged contract)। Full suite না চালানোর কারণ।
- Release gate: actual protected DB/media backup proof, applicable independent restore, deployment smoke **শুধু যখন live change হচ্ছে**।
- GitHub push/merge ও live deploy আলাদা status; migration ledger/flags change হওয়ার প্রমাণ ছাড়া deploy দাবি করবে না।
- কোনো safety gate ব্যর্থ হলে সেই নির্দিষ্ট release HOLD; একই ৯০০+ tests বারবার চালানো সমাধান নয়।

**Rule precedence:** এই 14-Nov owner update পুরোনো “প্রতিটি commit-এ full release test/backup QA” নির্দেশনার ওপর প্রযোজ্য। কিন্তু অপরিবর্তনীয় tenant/financial integrity এবং **live-risk backup/restore** requirements বাতিল করছে না। প্রত্যেক agent প্রথমে `AGENTS.md` ও এই rule পড়বে।
