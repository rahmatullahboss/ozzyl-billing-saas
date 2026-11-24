# Ozzyl Billing SaaS — বাংলায় শুরু করুন

## 2026-11-24 — OWNER OVERRIDE: POS first, ERP in parallel

**Current commercial scope supersedes the 2026-11-23 blanket all-started-V1 rule.** Ordinary POS commercial release is independent of ERP/specialist completion. Read [POS/ERP roadmap](docs/coordination/tasks/OZZYL-POS-ERP-RELEASE-ROADMAP-20261124-BN.md), [POS commercial checklist](docs/coordination/tasks/OZZYL-POS-COMMERCIAL-RELEASE-CHECKLIST-20261124-BN.md), [ERP gap tracker](docs/coordination/tasks/OZZYL-TRADING-ERP-GAP-TRACKER-20261124-BN.md). Preserve every ongoing task, existing active capability and source evidence; do not declare unfinished work complete. Shared stock/money/auth/migration/recovery dependencies remain POS P0. Unfinished capabilities fail closed and are not marketed. A00 exclusively coordinates source-first POS dependency closure and parallel ERP integration; no duplicate engines, no blind A00 merge, no unadmitted SQL, no safety-gate bypass. **Both releases remain HOLD until independently qualified.** Historical instructions below demanding every advanced module before POS are superseded only for release scope, not safety.


**হালনাগাদ নির্দেশনা:** ১১ নভেম্বর ২০২৬। বিদ্যমান Fastify + React/Vite + PostgreSQL সিস্টেমে **Capacitor Android source-ও GitHub `main`-এ merge হয়েছে**। সব নতুন কাজের আগে [Shared Web/Android Reuse-First & Update Runbook](docs/mobile/WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md) পড়ুন। বিদ্যমান কোনো feature, screen, API, scanner, financial flow বা Android app পুনরায় তৈরি নয়; single module owner-এর অধীনে একই code reuse/polish করতে হবে। পুরোনো planning document-এর “Android unmerged”, “কোড এখনও শুরু হয়নি” বা “কোনো catalog/stock নয়” বক্তব্য ঐতিহাসিক।

## নতুন এজেন্টের প্রথম কাজ

1. `AGENTS.md`, [README](README.md), [Shared Codebase & Reuse-First Runbook](docs/mobile/WEB-ANDROID-SHARED-CODEBASE-UPDATE-REUSE-RUNBOOK-20261111-BN.md) এবং [Engineering guardrails](docs/50-ENGINEERING-GUARDRAILS-BN.md) পড়ুন।
2. Actual branch, clean/dirty status ও local main SHA যাচাই করুন। মূল folder পুরোনো archived branch-এ থাকতে পারে; অন্যের পরিবর্তন অক্ষত রাখুন।
3. [বর্তমান architecture](docs/02-ARCHITECTURE-ADR.md), [data model](docs/03-DATABASE-TENANCY.md), [review snapshot](docs/49-ARCHITECTURE-DATABASE-REVIEW-BN.md) এবং feature contract পড়ুন।
4. Guardrails-এর F1–F9-এর প্রযোজ্য কাজ ও acceptance checks চিহ্নিত করুন। সব finding এখনো OPEN; documentation merge মানে runtime fix নয়।

## বর্তমান source-এর সক্ষমতা

- Verified-email signup/login, Google identity support, shop trial ও manually managed subscription; platform admin membership আলাদা।
- Server-calculated invoice, exact poisha, optional discount, immutable lines/payments, idempotency, receipt/reprint ও owner void।
- Reusable catalog, optional per-product piece-stock, barcode/QR labels; stock movement audit।
- Owner reports/CSV, retail analytics, owner-only expense/payment records; recorded full refund।
- Private product-media support আলাদা durable storage/configuration চায়। Tax code থাকলেও production activation বন্ধ।
- Legacy checkout fully-paid এবং checkout-এ stock কাটে। Credit sale/dues/partial handover-এর [অনুমোদিত contract](docs/44-CREDIT-SALES-DELIVERY-MASTER-CONTRACT-BN.md) আছে; source review baseline-এ order implementation নেই। অন্য branch-এর কাজ যাচাই ছাড়া main/live feature বলবেন না।

Source-এ feature থাকা, synthetic QA pass এবং live deployment যাচাই—পৃথক বিষয়। Runtime configuration/backup freshness বাস্তবে পরীক্ষা করতে হবে।

## অনুমতি ও হিসাব

Cashier নিজের আজকের অনুমোদিত বিল/summary দেখে; owner পূর্ণ shop reports, staff, expense ও settings পরিচালনা করে। Refund exception শুধু owner-controlled policy অনুযায়ী। Platform admin ডিফল্টভাবে merchant financial content দেখতে পারে না। প্রতিটি API-তে backend permission enforcement থাকতে হবে।

Money exact integer poisha; historical posted evidence বদলাবেন না। Invoice/payment/stock/audit/idempotency একই transaction। বিক্রি, টাকা আদায়, refund, outstanding, physical stock ও reserved stock আলাদা ধারণা। Revenue বা stock valuation-কে profit বলবেন না।

## কাজ ও যাচাই

- নতুন কাজ: verified latest GitHub `main` থেকে isolated task branch; reuse map + এক module-এর এক owner; local-only QA; independent review; non-force integration। [GitHub-first policy](docs/GITHUB-FIRST-LOCAL-QA-AGENTS-20261108.md) প্রাধান্য পাবে। কোনো Actions/CI/routine PR workflow নয়।
- Documentation-only কাজ: changed Markdown links, whitespace/diff, source consistency ও independent review। Runtime/SQL বদল না হলে production restart বা migration নয়।
- Backend/schema change: উপযুক্ত unit + real disposable PostgreSQL, tenant/role, exact money, concurrency/idempotency ও সংশ্লিষ্ট browser tests। Schema upgrade-এ restored-copy rehearsal ও recovery gate প্রয়োজন।
- Runtime release-এ `AGENTS.md`-এর standing authorization ও existing encrypted backup/restore/post-deploy gates মানুন। PASS/FAIL/SKIP এবং merge/push/deploy আলাদা রিপোর্ট করুন।

## সীমা

Purchases/suppliers/warehouse, payroll, full general ledger, offline final checkout, subscription auto-charge ও নতুন framework migration অনুমোদিত বর্তমান কাজের অংশ নয়। Ordinary receipt-কে NBR-certified fiscal invoice বলা যাবে না। Secret/customer record Git বা chat-এ প্রকাশ করবেন না।
