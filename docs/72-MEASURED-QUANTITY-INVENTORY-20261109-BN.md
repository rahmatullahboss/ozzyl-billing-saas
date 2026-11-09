# Ozzyl POS — ওজন/তরল/দৈর্ঘ্য অনুযায়ী বিক্রি ও মূল স্টক

তারিখ: ২০২৬-১১-০৯। সোর্স ব্রাঞ্চ: `task/weight-unit-stock-20261109`।

## ব্যবসার নিয়ম
- পণ্যের মূল পরিচয় একটাই। বিক্রয় ইউনিট বেছে রাখা হয়: `PCS, KG, G, L, ML, M, CM`।
- মূল স্টক **পূর্ণসংখ্যায়** রাখা হয়: PCS=পিস, KG/G=গ্রাম, L/ML=মিলিলিটার, M/CM=মিলিমিটার।
- ৫ KG খেজুর = ৫০০০ গ্রাম স্টক; বিক্রি ০.১০০ KG (১০০ গ্রাম) -> ৪৯০০ গ্রাম। বিলের প্রতি কেজি মূল্য × ০.১০০ = মূল্য।
- পিসের বিদ্যমান স্টক ও historical invoices অপরিবর্তিত। নতুন measured unit পণ্য তৈরির পর পরিবর্তন অবরুদ্ধ; পুরোনো পণ্যকে অগোচরে কেজি হিসেবে রূপান্তর **করা হয় না**।
- সেলিং ইউনিটে সর্বোচ্চ তিন দশমিক স্থান; সর্বনিম্ন ভৌত নির্ভুলতা ১ গ্রাম/মিলিলিটার/মিলিমিটার/পিস। যেমন ০.০০১ কেজি বৈধ, ০.০০১ গ্রাম অবৈধ। ১/১০০০ গ্রাম বিক্রি করতে আলাদা precision policy লাগবে।
- UI-তে দ্রব্যের বর্তমান স্টক যথাযথ unit সহ দেখায়; বিক্রয়ের দ্রুত ওজন বাটন; barcode scan-এ সঠিক পরিমাণ যোগ; ডিসকাউন্ট ও বিলের বিদ্যমান exact-poisha rounding অপরিবর্তিত।
- Invoice line-এ `unit_code` immutable snapshot; বিল/প্রিন্ট ও ডেলিভারি চালানে প্রয়োজনমতো '১০০ গ্রাম', '২৫০ মিলিলিটার' প্রদর্শন।
- পুরোনো `stock_on_hand`, `reserved_pieces` এবং ledger `delta_pieces` কলাম নতুন measured পণ্যে **base units** বোঝায়; স্কিমার নাম historical compatibility-র জন্য অপরিবর্তিত।

## সীমাবদ্ধতা ও ভবিষ্যৎ ফিচার
- এটি bulk loose-goods বিক্রয়ের initial measured-unit ভিত্তি। স্বয়ংক্রিয় USB weighing scale, variable-weight embedded barcode, প্যাকেট/কার্টন→ভেতরের গ্রাম conversion, batch/expiry/lot, উৎপাদন-ক্ষয়, supplier purchase ledger ও রেস্টুরেন্ট/ফার্মেসির বিশেষ workflow অন্তর্ভুক্ত নয়।
- স্টক পরিবর্তনের জন্য Owner Stock Adjustment বিদ্যমান; যুক্ত ইনভয়েসে stock deduction server-side transactional এবং idempotent।
- Low Stock threshold ও Damage entry মালিকের নির্বাচিত বিক্রয়-ইউনিটে দেখায়; server-side integer base units-এ একই স্টক ও audit ledger আপডেট হয়।
- Retail Insights-এর বর্তমান cost valuation stock-এর গ্রাম/মিলিলিটার/মিলিমিটারকে প্রতি কেজি/লিটার/মিটার cost price দিয়ে সঠিকভাবে ভাগ করে গণনা করে; মিশ্র এককের স্টক বা daily sold quantity যোগ করে বিভ্রান্তিকর ‘পিস’ সংখ্যা দেখায় না। Top-five product ranking মূল্যের ভিত্তিতে এবং প্রতিটির quantity-তে নিজস্ব unit দেখায়।
- কোনো দোকানের আগে থেকে থাকা পিস পণ্যকে KG-তে রূপান্তরের জন্য মালিক-অনুমোদিত dedicated migration ও reconciliation দরকার; এখানে তা করা হয়নি।
- Labels-এর print count measured inventory-তে গ্রামসংখ্যা নয়, default ১; আগে যেমন ৫০০০ labels তৈরি হতে পারত সেই সমস্যা এড়ানো হয়েছে।
- কাস্টম decimal scale fractional-gram precision বা বৃহৎ bulk import দরকার হলে নতুন verified design contract প্রয়োজন।

## যাচাই
- `node --import tsx scripts/verify-weighted-stock-qa.mjs` — এলোমেলো নামে disposable localhost PostgreSQL, দুবার schema migration, unit tests, normal sale/replay/void, measured tracked reservation/partial handover, immutable unit snapshot; শেষে QA ডাটাবেস মুছে ফেলে।
- `npm run build` — TypeScript + Vite + Fastify/esbuild।
- সম্পূর্ণ regression, browser UAT, backup/restore ও production release evidence আলাদা gate; PASS না হলে deploy নয়।
