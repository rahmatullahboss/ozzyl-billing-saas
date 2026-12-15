# Ozzyl Billing — ঝুঁকি অনুযায়ী ন্যূনতম QA, পুনরাবৃত্তি নিষিদ্ধ, দ্রুত Release

**কার্যকর ১৪ নভেম্বর ২০২৬। টেস্ট চালানোর সময়সূচি আপডেট ৩ ডিসেম্বর ২০২৬।** সব agent ও A00 সংশ্লিষ্ট পরিবর্তনের প্রয়োজনীয় পরীক্ষা চালাবে, প্রযোজ্য পুরোনো PASS ব্যবহার করবে এবং রিলিজের আগে প্রয়োজনীয় গেট যাচাই করবে। [AGENTS.md](../AGENTS.md)

## ডেভেলপমেন্টের সময় লোকাল পরীক্ষা, প্রয়োজন হলে রাতে বড় রান

- **কাজ চলাকালীন** `pcare`-এ পরিবর্তনের প্রভাবে যে পরীক্ষা দরকার, সেটুকু চালাও। রিপোর্টে পরীক্ষা ও baseline SHA রাখো। প্রতিটি edit, commit বা development checkpoint-এর জন্য পূর্ণ suite চালানো বাধ্যতামূলক নয়। Docs-only পরিবর্তনে diff, লিংক ও নীতির সামঞ্জস্য যাচাই করো।
- **সাধারণ development বা docs merge-এর আগে** যে agent কাজ করেছে, সে নিজেই diff, প্রযোজ্য checks ও merge-এর scope রিভিউ করবে। সব ঠিক থাকলে non-force merge করবে। আলাদা reviewer নেওয়া ঐচ্ছিক।
- **বড় regression দরকার হলে** A00 বাংলাদেশ সময় রাতে উপযুক্ত সময়ে একটি clean candidate-এ প্রয়োজনীয় পরীক্ষাগুলো একসঙ্গে লোকালি চালাতে পারে। চালুর আগে SHA ও scope লিখে রাখো। শেষে PASS/FAIL/SKIP ও প্রমাণ দেখে শুধু ব্যর্থ বা পরিবর্তিত অংশ ধরে কাজ চালাও। রান চলাকালে স্বাধীন কাজ এগিয়ে নাও। একই shared QA resource-এর রান সিরিয়াল রাখো।
- GitHub-এ source ও review থাকবে। GitHub Actions, hosted CI/CD ও automated deploy বন্ধ থাকবে। রাতের রান ম্যানুয়ালি শুরু করা যাবে। প্রতি রাতে চালানো বাধ্যতামূলক নয়।
- **Release workflow** কাজ শেষ করে নিজের diff ও প্রভাবিত test review করো, main-এ merge করে deploy করো। মালিক deployed software ব্যবহার করে ফল জানাবেন। আলাদা সাইন-অফ প্রয়োজন নেই। [বর্তমান নির্দেশনা](../AGENTS.md)

## POS project access: `$pos` connector only (Owner directive, 15 December 2026)

- `$pos` (Pos/CodexPro) connector is the sole ChatGPT tool for accessing the Owner's **PKR server**, its authorized POS workspace, and running local project commands. **Do not use Desktop Commander or Remote Desktop Commander.** This supersedes earlier `pcare` Remote Desktop access guidance.
- Start with `Pos.open_current_workspace`; when `/data/pos` is not a Git repository, select the verified approved repository via `Pos.open_workspace`. Load repository AGENTS instructions and inspect exact checkout/source SHA before touching code. Use Pos file/inspection/edit/git tools; use Pos's approved `bash` only for targeted tests/build/runtime checks.
- Do not assume access to the PKR server proves that a `pcare`-named test-host guard is satisfied. Verify actual host identity and applicable QA host policy. Never spoof hostname, bypass `scripts/require-local-qa-host.mjs`, or represent a different host or hosted CI as approved local QA.
- If the Pos connector times out or becomes unavailable, record `POS_CONNECTOR_UNAVAILABLE`, keep affected QA/merge/release gates unverified, and do not ask for Desktop Commander. GitHub source or documentation edits can proceed separately, but are not local QA evidence.
- Money/refund/stock/tenant/RLS/PG18 related QA remains risk-based and host-verified; record exact command, commit SHA, exit code, scope and PASS/FAIL. Documentation-only changes do not require runtime rebuild or database migration.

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

## ৩. Automatic backup — development থেকে সম্পূর্ণ আলাদা (Owner override: 15-Nov)

- **Development, tests, build, merge, push, QA:** **backup/restore gate নেই**। Automatic backup job-কে development agent চালাবে, পুনরায় trigger করবে বা PR merge-এর জন্য condition বানাবে না। R2-তে নতুন object/restore প্রতিটি commit-এর জন্য বাধ্যতামূলক নয়।
- **Production operations:** বর্তমান VPS-এ daily **03:25 UTC** encrypted PostgreSQL + private WebP R2 backup এবং two-hour watchdog আগে থেকেই configured। Cron স্বয়ংক্রিয়ভাবে চলবে, development process-এর ওপর নির্ভর করবে না। Automated job-এর বাস্তব success, original DB+media receipt এবং restore health **read-only** যাচাই করবে। Existing valid, source-matched recovery evidence থাকলে **নতুন manual backup নয়**।
- **Production live mutation safety:** schema/data/auth/finance/runtime cutover-এর আগে verified auto-backup-এর age, SQL ledger checksum, DB+media recovery contract এবং live-state applicability যাচাই করবে। Actual scheduled evidence expired, failed, DB-only, unpaired বা inconsistent হলে **শুধু live cutover HOLD**, development নয়। Scheduled failure হলে automatic backup operator/cron repair আলাদা incident task; কোনো fake marker, CI bypass বা silent override নয়।
- **Backup source/cron পরিবর্তন**: শুধু তখন focused source tests এবং approved operator QA করবে; ordinary application development বা unrelated code change এই কাজ trigger করবে না।
- **Feature activation**: Smart Pack, Courier, Domain, payments, providers ও printing/hardware আলাদা evidence অনুযায়ী চলবে। Required real provider credentials, permissions, migration checks বা safety acceptance না থাকলে ওই feature OFF/HOLD।

## ৪. প্রতিটি কাজের সংক্ষিপ্ত report format

- Baseline SHA → candidate/integration SHA, touched files, user-visible change।
- Risk: `docs | UI | API | financial | auth | schema | backup | deployment`।
- Tests **run now** (targeted PASS/FAIL/SKIP) ও tests **reused** (source SHA, unchanged contract)। Full suite না চালানোর কারণ।
- Live deployment-এ সংশ্লিষ্ট migration, readiness এবং rollback evidence লিখো।
- GitHub push/merge ও live deploy আলাদা status; migration ledger/flags change হওয়ার প্রমাণ ছাড়া deploy দাবি করবে না।
- সমস্যা হলে কারণ ঠিক করো বা rollback করো এবং actual ফল লিখো।

Production-এ বিদ্যমান scheduled backups ও rollback tooling ব্যবহার করো। বর্তমান release workflow [AGENTS.md](../AGENTS.md)-এ আছে।
