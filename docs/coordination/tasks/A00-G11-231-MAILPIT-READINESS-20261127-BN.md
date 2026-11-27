# A00 — G11 Full-231 Authenticated QA-এর Mailpit readiness সংশোধন

**তারিখ:** ২৭ নভেম্বর ২০২৬। Production mail provider, auth handler ও আর্থিক transaction writer অপরিবর্তিত।

## বাস্তবভাবে দেখা সমস্যা

একই exact candidate-এর original G11 ২৭-case authenticated Fastify/PostgreSQL18 পরীক্ষার একটি run-এ `signup HTTP 503 MAIL_UNAVAILABLE` এসেছিল। পরে isolated PostgreSQL18 migration 231/231 সম্পন্ন হলেও QA fixture-এর SMTP/HTTP readiness নিশ্চিত না থাকায় `ECONNRESET` দেখা যায়। এটি **পাস হিসেবে গণনা করা হয়নি**। Temporary instrumentation দিয়ে নিশ্চিত করা হয়েছে, ২৩১-schema PostgreSQL migration সফল হলেও Mailpit availability পরীক্ষা আলাদাভাবে প্রয়োজন।

## সংশোধন ও পরীক্ষা

- `scripts/a00-g11-mailpit-ready.mjs`: শুধুমাত্র `NODE_ENV=test`, localhost port, SMTP `220` greeting এবং HTTP 200-ready response দুটোই যাচাই করে; স্বয়ংক্রিয়ভাবে কোনো মেইল পাঠায় না, production endpoint ব্যবহার করে না। প্রস্তুত না হলে bounded retry শেষে fail-closed error দেয়। Failure diagnostic শুধু SMTP/HTTP boolean দেখায়—কোনো token, email, secret বা customer data নয়।
- `scripts/a00-v1-231-g11-auth-qa.mjs`: original Agent6 source-owned temporary fixture-এ **মাইগ্রেশন ও schema permissions যাচাইয়ের পরে, authenticated G11 API run-এর আগে** readiness check যুক্ত। মূল Agent6 script এবং production mail.ts/app.ts অপরিবর্তিত। Source-owned ২৭টি HTTP assertion শিথিল হয়নি।
- Reproduction: `A00_G11_AUTH_231_QA=YES NODE_ENV=test node scripts/a00-v1-231-g11-auth-qa.mjs`। সংশোধিত fixture **পরপর দুইবার exit 0 / 27/27 PASS**: `A00_G11_231_MAILPIT_SMTP_HTTP_READY_PASS`, `A00_231_G11_FINANCE_COMPAT_AUTHENTICATED_27_PASS`, original migration ledger 231 এবং original container cleanup PASS। Synthetic local SMTP/HTTP readiness এবং mail-failure guard অপরিবর্তিত থাকার source tests **4/4 PASS**।
- `scripts/a00-v1-231-frozen-source-acceptance.mjs` Core G11 receipt এখন readiness এবং original ২৭-case success দুটোই দাবি করে। Mailpit অনুপস্থিত থাকলে test red থাকবে, success জাল হবে না।

## সীমা

এটি **QA reliability fix**, production email deliverability certification বা real merchant acceptance নয়। G11's four historical original skipped files full-231 32/32 PASS আলাদা প্রমাণ। Historical migration 87 + proposed forward 144 unadmitted, live all-installations census gate এখনও exit 2। Production release অনুমোদিত নয়। SMS/provider OFF, Main/live SQL/সার্ভিস অপরিবর্তিত।
