# Ozzyl Billing — Fullscreen Billing ও ব্র্যান্ডিং Production Release

**তারিখ:** ৮ নভেম্বর ২০২৬ (বাংলাদেশ)  
**Release status:** **TECHNICAL DEPLOYMENT PASS**; authenticated live merchant ও physical printer/scanner UAT এখনও বাকি।  
**Live:** https://billing.ozzyl.com/  
**UI integration source:** `420675595ca6c5ef4415a05120d5b8a71311522b`  
**Final deployed source:** `d05e95857a26468654621dec199dfc893a33707a`  
**Final Docker tag:** `ozzyl-billing:release-d05e958-20261108`  
**Verified running image ID:** `sha256:1f8094abba76025b33f1e2972b6ac585ffa95618aab0105fa1de48c0ab7c7288`

## Scope
- **শুধু নতুন বিল (checkout) view:** sidebar display:none; full browser width ব্যবহার; existing product entry, discount, customer, receipt ও finance/API logic অক্ষত।
- Owner-এর জন্য ড্যাশবোর্ডে ফেরা, Cashier-এর জন্য আজকের হিসাবে ফেরা এবং sidebar ছাড়া logout access।
- Landing, login, mobile navigation, platform-admin labels, title ও OG/Twitter metadata-তে user-visible “SaaS” বাদ; নাম **Ozzyl Billing**। Internal CSS/file/config identities পাল্টানো হয়নি।
- বিদ্যমান 1200×630 social-share PNG-তে লোগোর নিচের **“BILLING SAAS” → “BILLING”**; বাকি artwork অক্ষত। Cached unfurl এড়াতে social image URL-এ `?v=2`।
- কোনো SQL migration, monetary calculation, identity/RBAC contract বা subscription ledger পরিবর্তন করা হয়নি।

## Exact-source QA
1. Latest main-এর সাথে conflict-free integration; code and build on combined candidate PASS।
2. `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts` — canonical disposable PostgreSQL permissions/10 FORCE RLS PASS; stock **7/7**, ops **18/18**, TypeScript ও Vite/API build PASS।
3. Full isolated Chrome/Fastify/PostgreSQL QA — **16/16 browser batches, 31/31 spec files PASS**। বড় refund suite-এর দুটি ব্যাচ একসঙ্গে চালালে runner-এর 110-second সীমা ছুঁয়েছিল; আলাদাভাবে দুটোই PASS। পুরোনো sidebar selector-নির্ভর retail integration test সংশোধন করে আবার PASS।
4. `npx tsx scripts/verify-retail-qa.ts` — **155 PASS / 0 FAIL / 4 gated SKIP**; restored synthetic snapshot 28 tables/22 forced RLS PASS। এক পূর্ববর্তী heavy parallel run 90s timeout হয়েছিল, পরের isolated rerun PASS।
5. `npm run restore:qa` — isolated local restore **PASS**, 39 verified metrics। `npm audit --omit=dev --audit-level=high` — **0 vulnerabilities**।
6. Final social-image-only commit-এর পরে `npm run build` PASS এবং `browser-tests/social-preview.spec.ts` **1/1 PASS**।
7. Generated visual evidence screenshots source commit-এ অন্তর্ভুক্ত করা হয়নি; test-only পরিবর্তন task-owned stash-এ রাখা হয়েছে।

## Production release safety ও runtime evidence
- Predeploy encrypted R2 backup `ozzyl-billing-2026-11-08T10-57-37.411Z-44fab790.pgc.gcm` — checksum + PostgreSQL/media restore PASS।
- Final social-image release-এর আগে আবার backup `ozzyl-billing-2026-11-08T11-09-33.264Z-2cb89a0a.pgc.gcm` — checksum + restore PASS।
- Exact source-এর restored production-copy rehearsal **PASS**: 17 financial baseline metrics অপরিবর্তিত, 20 forced-RLS table, least-privilege role, two-tenant isolation, finance 7/7 integrity zero, 11 original invoices retained; production database mutation false।
- Previous app image rollback tags হিসেবে রাখা হয়েছে; new Docker build PASS। Deployment: `docker compose --env-file .env.production -f compose.yml up -d --no-deps --no-build --force-recreate app`। PostgreSQL ও Cloudflare tunnel recreate হয়নি।
- Migration command `applied=0, skipped=23, targetSchemaModified=false`।
- Running container's image ID final release image-এর সঙ্গে মেলে; app ও PostgreSQL HEALTHY, tunnel running।
- Local `/api/ready` **200**; anonymous `/api/me` **401**। HTTPS read-only Chrome homepage ও direct signup **200**; CTA/form desktop+mobile PASS। কোনো production shop, bill, email বা payment smoke-test-এ তৈরি করা হয়নি।
- Live page metadata-তে versioned image URL verified, visible “Ozzyl Billing SaaS” metadata অনুপস্থিত। Served PNG SHA256 `d55cd9c1b972f21734d29e5dcd19704e3ff3f9b1d0399b710b69495367a94b99` — committed local PNG-এর সঙ্গে exact byte match।
- Final postdeploy R2 archive: `ozzyl-billing-2026-11-08T11-12-10.969Z-86f19d2b.pgc.gcm` — checksum, isolated PostgreSQL+media restore PASS; restored-copy finance/RLS gate PASS।

## Not certified
- Approved authenticated production Owner/Cashier-এর real full-width billing UI/receipt flow UAT হয়নি; local real-browser synthetic QA PASS হলেও সেটিকে live user confirmation বলা যাবে না।
- Physical scanner, Bangla POS58/POS80 thermal printer, cutter, Bluetooth এবং A4/A5 print verification এখনও প্রয়োজন।
- এই release-এর backup-এ media objects 0 ও active references 0; **nonempty media-file restore** প্রমাণিত নয়।
- Rendered screenshot concept production code-এর বিকল্প নয়; deployed source/image ও actual endpoint verification-ই release evidence।
