# Engineering guardrails — ভবিষ্যৎ এজেন্টের বাধ্যতামূলক নির্দেশনা

**Owner-authorized:** ৬ নভেম্বর ২০২৬। **Scope:** Ozzyl Billing SaaS-এর ভবিষ্যৎ architecture, backend, database, reporting ও recovery কাজ।

এই নির্দেশনা [architecture/database review](49-ARCHITECTURE-DATABASE-REVIEW-BN.md)-এর সিদ্ধান্তকে কাজের নিয়মে রূপ দেয়। এটি runtime fix নয়। F1 migration ledger/lock live; F2 recovery partial; F3/F4/F7/F8/F9 আংশিক deployed, F5/F6 OPEN। বর্তমান অবস্থার বিস্তারিত [release 65](65-20261107-FINANCE-CUSTOMER-REPORT-PRODUCTION-RELEASE-BN.md)-এ। কেবল নথি লেখাকে runtime বাস্তবায়ন বলা যাবে না। মানুষের সর্বশেষ স্পষ্ট নির্দেশ অগ্রাধিকার পাবে।

## 1. কাজ শুরুর আগে

1. `AGENTS.md`, `README.md`, এই নথি, [বাস্তব architecture](02-ARCHITECTURE-ADR.md), [বাস্তব data model](03-DATABASE-TENANCY.md) এবং feature-specific contract পড়ুন।
2. `git status`, branch, local `main` SHA ও worktree যাচাই করুন। `ozzyl-billing-saas` নামের folder-ই সর্বশেষ main—এমন অনুমান করবেন না। Archived Hono branch বা অন্য agent-এর integration branch-কে released source হিসেবে ব্যবহার করবেন না।
3. কোন module/schema/API বদলাবে, কোন F finding প্রযোজ্য এবং অপরিবর্তিত কী business invariant রক্ষা করতে হবে—কাজের নোটে লিখুন। প্রত্যেক ছোট task-এ সব OPEN finding fix করা প্রয়োজন নেই।
4. Current implementation, proposed design, QA evidence এবং live deployment state আলাদা লিখুন। Commit/schema version ছাড়া পুরোনো PASS report দিয়ে বর্তমান release certify করবেন না।
5. অন্যদের uncommitted কাজ অক্ষত রাখুন। Main occupied হলে task branch/clean isolated worktree ব্যবহার করুন। Migration নম্বর latest main ও active integration coordinator-এর সঙ্গে মিলিয়ে নিন; 021 ইতিমধ্যে invoice discount।

## 2. স্থায়ী architecture boundary

- Fastify + Node.js + React/Vite + PostgreSQL modular monolith বজায় রাখুন। নতুন framework, microservice, database-per-shop, Redis বা queue যুক্ত করার আগে প্রয়োজনের প্রমাণ ও প্রযোজ্য owner authorization থাকতে হবে।
- HTTP route → validated contract → authorization/domain service → tenant-scoped repository। নতুন domain repository যেন `app.ts` বা Fastify-এর error class import না করে; framework-independent error/contract module ব্যবহার করুন। বিদ্যমান circular coupling ভবিষ্যৎ সংশ্লিষ্ট refactor-এ কাটুন।
- Checkout transaction ছোট রাখুন। Email, image processing, external payment call বা printer operation financial DB transaction-এর মধ্যে করবেন না। Commit-এর পরে external কাজ ব্যর্থ হলেও posted bill হারাবে না।
- Code-backed capability matrix ও ERD update একই change-এর অংশ। Proposed table, feature flag বা isolated branch-কে implemented/live বলা যাবে না।

## 3. Tenant, role ও identity

- Tenant business query-তে explicit `shop_id` এবং প্রযোজ্য forced RLS দুটোই রাখুন। Tenant relation-এ `(shop_id,id)` composite FK/unique ব্যবহার করুন।
- Authenticated membership থেকে tenant নির্বাচন করুন। Pool-এ কেবল transaction-local `set_config('app.shop_id', ..., true)`; session-level tenant SET নিষিদ্ধ।
- Every tenant endpoint-এ identity, active membership, OWNER/CASHIER policy এবং write-এর subscription entitlement যাচাই করুন। Public signup/login/health/config-এর public boundary explicit রাখুন; সেগুলোতে tenant membership দাবি করবেন না। Sensitive mutation-এর transaction-এ mutable authorization evidence পুনরায় যাচাই ও উপযুক্ত row lock নিন; consistent lock order লিখুন।
- Global identity/platform table-এ tenant policy অন্ধভাবে বসাবেন না। Global control role ও tenant data-এর privilege boundary লিখিত থাকতে হবে। Platform admin grant merchant bill পড়ার স্বয়ংক্রিয় অনুমতি নয়।
- Runtime DB role non-owner, NOSUPERUSER, NOBYPASSRLS; migrations আলাদা owner credential-এ। Readiness hardening-এ role attributes, schema version এবং required privileges যাচাই করতে হবে।
- Cashier-এর default own-today bills/summary; owner-only reports/export/cost/expense নিষিদ্ধ। Refund-এর owner-controlled exception feature contract অনুযায়ী; default OFF। নতুন response-এ owner-only field frontend-এ লুকানোর জন্য ফেরত দেবেন না।

## 4. Exact money, immutable evidence ও atomic writes

- Money integer poisha; quantity exact decimal/thousandths; rounding policy explicit। Arithmetic BigInt/exact decimal-এ করুন। JS Number-এ রূপান্তরের আগে safe-integer guard, aggregate-সহ; প্রয়োজন হলে decimal-string API contract নিন।
- একই transaction-এ invoice number, invoice/lines, discount/tax snapshot, payment, stock effect, audit ও idempotency result লিখুন। Client-supplied total বিশ্বাস করবেন না।
- Invoice original amounts/line snapshots/payment/refund/stock audit evidence অপরিবর্তনীয় রাখুন। Correction হবে অনুমোদিত status/event/compensating entry দিয়ে; historical financial rows delete/rewrite নয়।
- Row CHECK দিয়ে স্থানীয় invariant; cross-row reconciliation-এর জন্য উপযুক্ত deferred trigger বা constrained posting boundary বিবেচনা করুন। API এবং DB protection-এর পার্থক্য স্পষ্ট রাখুন।
- Legacy fully-paid checkout-এ payment sum=total। Credit sale অনুমোদিত হলে পৃথক contract মানুন; সব invoice-এ paid=total constraint বসাবেন না। Paid cache, payment event sum, discount/tax/line totals reconcile করতে হবে।
- Write retry-তে একই idempotency key, canonical request hash ও conflict detection বজায় রাখুন। Whole transaction-এর bounded retry শুধু উপযুক্ত `40001`/`40P01`-এর জন্য; failed transaction-এর এক SQL আলাদা retry নয়। Replayed operation নতুন stock/payment/audit event তৈরি করবে না।

## 5. Concurrency, report ও capacity

- বহু-query report response একই logical snapshot ব্যবহার করবে: read-only `REPEATABLE READ` অথবা single-statement aggregate। Existing Read Committed helper-কে global পরিবর্তন করে সব write-এর semantics বদলাবেন না।
- বিক্রি/discount/net sale, payment-date collection, refund-date outflow ও outstanding snapshot আলাদা metric। Original sale-period-এর current net report-কে cash balance বলবেন না। Gross catalog analytics-এর label বজায় রাখুন।
- Bangladesh date window, cashier today boundary এবং event dates একই contract-এ সংজ্ঞায়িত করুন। Cross-date sale/refund/collection tests দরকার।
- Pool acquisition, statement, lock ও idle-in-transaction-এর justified time budget দিন; error/rollback/release handling পরীক্ষা করুন। Timeout দিয়ে financial success গোপন করা যাবে না—unknown outcome একই key-তে recover করতে হবে।
- Product locks canonical sorted order; stock কখনও negative নয়; same-product multiple line aggregate এবং last-unit concurrency পরীক্ষা করুন। Invoice number-এর per-shop serialization profiling ছাড়া বদলাবেন না।
- Representative data-তে query plans, p95 checkout/report latency ও pool wait মাপুন। Table/index থাকা বা unit PASS মানেই capacity verified নয়। Pagination/date/export bounds বজায় রাখুন।

## 6. Migration discipline

- Live: append-only migration files + `schema_migrations(filename,checksum,applied_at,baselined)` + transaction-scoped migrator advisory lock; 19 entries verified at `347a69a`. Historical SQL অপরিবর্তিত রাখুন; নতুন migration যোগ করার আগে checksum, baseline, concurrent run, re-run এবং restored-production-copy rehearsal যাচাই করুন।
- Applied SQL নীরবে edit/reorder/renumber নয়। ইতিমধ্যে পরিবর্তিত historical migration থাকলে reconciliation plan দিয়ে নতুন forward migration-এ নিয়ম স্থির করুন; database history আন্দাজ করে backfill নয়।
- Fresh disposable DB এবং production-backup থেকে isolated restored copy—দুটিতে upgrade rehearsal করুন; data fingerprints, constraints, grants ও RLS অক্ষত আছে কিনা দেখুন। Re-run/no-op path-ও যাচাই করুন।
- Existing row-তে সত্য নয় এমন stock/payment/tax evidence synthesize করবেন না। Long locks, full-table validation, backfill volume এবং rollback compatibility লিখুন। Financial write হওয়ার পরে destructive down-migration দিয়ে data মুছবেন না।

## 7. Recovery ও release evidence

- Encrypted offsite DB backup, private media, separate recovery key ও explicit retention/RPO/RTO policy দরকার। Daily pg_dump-কে PITR বা zero-data-loss বলবেন না। নতুন reliability promise-এর আগে WAL/PITR ও availability requirement মূল্যায়ন করুন।
- Production restore gate-এ current tenant-table manifest সম্পূর্ণ পরীক্ষা করুন; শুধু পুরোনো fixed 9-table list নয়। Snapshot-এর 16 table count চিরস্থায়ী magic number নয়—নতুন table এলে manifest ও checks বাড়াতে হবে।
- Disposable restore-এ least-privileged app role bootstrap, grants, FORCE RLS ও two-tenant probes; invoice/line/discount/tax/payment/refund/stock/counter/audit reconciliation এবং API receipt smoke চালান। Superuser SELECT বা archive checksum একা app recovery প্রমাণ নয়।
- DB/media pair-এর manifest, object hashes ও retained historical objects যাচাই করুন। পুরোনো snapshot-এর reference নিরাপদ না করে media garbage collection নয়। বর্তমান DB/media archive caps 256/128 MiB; limit পার হওয়ার আগে streaming recovery ও memory/disk budget নির্ধারণ করুন।
- Schema/runtime release-এ existing encrypted backup+independent restore gate, local release tests এবং post-deploy health/permissions evidence মানতে হবে। Gate ব্যর্থ হলে runtime release থামবে; docs-only local merge-এর কারণে production restart বা live migration চালাবেন না।
- Documentation-only change-এ diff/whitespace, local Markdown link, schema/source consistency ও independent review যথেষ্ট। Runtime, SQL, dependency বা executable change থাকলে তার উপযুক্ত integration/browser/recovery checks প্রয়োজন; skip-কে PASS গণ্য নয়।

## 8. Credit / partial payment / deferred delivery

[Master contract](44-CREDIT-SALES-DELIVERY-MASTER-CONTRACT-BN.md) এবং `shared/order-delivery-contract.ts` মানুন। Physical stock, reserved stock, payment ও actual handover পৃথক। Partial deliveries-এর event identity বর্তমান এক-SALE-per-invoice-line uniqueness-এর সঙ্গে compatible করতে হবে। Collection/refund event date, overpayment/overdelivery protection, legacy checkout parity, cancellation ও stock reservation concurrency একসঙ্গে যাচাই ছাড়া full-payment restriction সরাবেন না।

## 9. Open review register ও গ্রহণযোগ্যতার শর্ত

সব finding-এর baseline [review](49-ARCHITECTURE-DATABASE-REVIEW-BN.md), main `0a1361f`। এই documentation change এগুলো বাস্তবায়ন করে না।

| ID | অবস্থা | পরবর্তী কাজ ও acceptance evidence |
|---|---|---|
| F1 | DEPLOYED · VERIFIED `5e14863` | Live 20-entry SHA-256 migration ledger with advisory lock (024 applied 1/skipped 19); restored-production-copy migration twice PASS. Earlier concurrent/checksum corruption controls unchanged; see releases 52 and 59. |
| F2 | PARTIAL · P1 | Release 59 before/after encrypted R2 DB+media checksum/restore PASS; 17 fingerprints unchanged, 20 FORCE-RLS tables, app-role grants and two-tenant probe PASS. Nonempty real media, PITR/RTO ও intentionally broken full-gate failure certification এখনও বাকি। |
| F3 | PARTIAL DEPLOYED · P2 | `a512738`: Sales/Expense/Retail/Customer read-only REPEATABLE READ; native PG concurrent snapshot/read-only/no-cross-tenant test PASS. Full HTTP concurrent post/void/payment/refund reconciliation & representative latency still OPEN; see release 65 |
| F4 | PARTIAL DEPLOYED · P2 | Release 59 separates issue-date sales, payment-received-date collections and refund-recorded-date outflow, with mixed-date isolated tests. Provider-settlement reconciliation, full historical cash-flow reporting and merchant UAT remain open. |
| F5 | PARTIAL CODE & ISOLATED QA · P2 | Seven read-only reconciliation rules added to restored-production-copy preflight (invoice/payment, overpaid, expense/payment, stock bounds, reservation, handover), native contradictory-data QA 105 PASS/4 SKIP; production backup restored-copy 7/7 PASS. Other cross-row/tax/refund/stock-movement invariants still OPEN; see [66](66-20261107-F5-RESTORED-FINANCE-INTEGRITY-GATE-BN.md). |
| F6 | OPEN · P2 | Bounded DB/pool/lock waits ও retry policy; lock contention, deadlock, connection failure ও unknown-commit replay evidence |
| F7 | PARTIAL DEPLOYED · P2 | Owner Sales Report plus `a512738` Customer statement/history and historical tax snapshots now reject unsafe JS integer conversion. Remaining module-wide aggregates and decimal-string contract need independent acceptance; see release 65. |
| F8 | PARTIAL DEPLOYED · P2 | Release 59 migration 024 enabled live invoice_sequences FORCE RLS and restricted app grants; restored-copy cross-tenant counter denial and role probes PASS. Remaining control-plane privilege/schema boundaries require acceptance. |
| F9 | PARTIAL DEPLOYED · P2 | `a512738` separated shared `HttpError` identity and removed Expense/Order repository's Fastify app-bootstrap imports, with API compatibility tests. Remaining module decomposition, current ERD and capability docs still OPEN; see release 65 |

F9-এর framework-independent error অংশ `a512738`-এ deployed; অন্য app.ts coupling ও পূর্ণ ERD/capability documentation এখনও বাকি, তাই F9 পুরোপুরি CLOSED নয়। কোনো finding CLOSED করতে সংশ্লিষ্ট implementation commit, exact test commands/results, test scope/date এবং remaining limitation এই register-এ যোগ করুন। Proposed/implemented-in-branch/merged-to-main/deployed আলাদা status দিন। Hard-coded date/SHA/line number পুরোনো হলে fresh source পুনরায় পড়ুন।

## 10. Agent handoff

কাজ শেষে সংক্ষেপে দিন: base/result SHA, changed behavior/files, affected F IDs, invariant evidence, tests PASS/FAIL/SKIP এবং skipped reason, migration/recovery impact, local merge/push/deploy-এর পৃথক যাচাইকৃত status। এই নথি নিজে থেকে feature scope, external message, destructive operation বা deployment-এর নতুন অনুমতি দেয় না।

## Primary references

- [PostgreSQL 18 RLS](https://www.postgresql.org/docs/18/ddl-rowsecurity.html)
- [PostgreSQL 18 isolation](https://www.postgresql.org/docs/18/transaction-iso.html)
- [PostgreSQL 18 constraints](https://www.postgresql.org/docs/18/ddl-constraints.html)
- [PostgreSQL 18 PITR](https://www.postgresql.org/docs/18/continuous-archiving.html)
- [node-postgres pooling](https://node-postgres.com/apis/pool)

Implementation-এর সময় dependency/version-specific আচরণ current official documentation ও বাস্তব tests দিয়ে যাচাই করুন।
