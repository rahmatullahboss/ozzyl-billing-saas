# Ozzyl Billing SaaS — বাংলায় শুরু করুন
**তারিখ:** ৫ নভেম্বর ২০২৬। **অবস্থা:** গবেষণা ও ডকুমেন্টেশন সম্পন্ন; সফটওয়্যারের কোড/টেস্ট/ডেপ্লয় এখনো শুরু হয়নি।

## মালিকের নির্দেশ — V1 অনেক ছোট
প্রথম ভার্সন শুধু বিল তৈরি, বিলের হিসাব রাখা, মালিকের পূর্ণ রিপোর্ট ও কর্মচারীর সীমিত অ্যাক্সেস। **কোনো ইনভেন্টরি, পণ্য তালিকা, স্টক, বারকোড, ক্রয়, সাপ্লায়ার, শিফট, পূর্ণ অ্যাকাউন্টিং, দেনা বা অফলাইন বিক্রি নয়।**

### কর্মচারী
- নিজের দোকানে লগইন করে বিল করতে পারবে: আইটেমের নাম/বিবরণ, পরিমাণ, দাম → মোট → টাকা গ্রহণ → কনফার্ম → প্রিন্ট।
- আজ নিজের করা বিল সংখ্যা, মোট বিল, সংগৃহীত টাকা ও নিজের আজকের বিল প্রিন্ট করতে পারবে।
- পুরোনো দিন, অন্য কর্মচারী, দোকানের সব সময়ের মোট আয়, রিপোর্ট বা CSV দেখতে পারবে না। অ্যাক্সেস শুধু UI-তে লুকানো নয়, সার্ভারেও বন্ধ।
- মালিক চাইলে আলাদাভাবে **শুধু আজকের দোকানের মোট** দেখার অনুমতি দিতে পারবেন; ডিফল্ট বন্ধ।

### দোকানের মালিক
- সব বিল, তারিখভিত্তিক রিপোর্ট, কর্মচারীভিত্তিক বিল, ক্যাশ/ম্যানুয়ালি রেকর্ড করা মোবাইল/ব্যাংক সংগ্রহ, CSV এক্সপোর্ট ও ভুল বিল বাতিলের অডিট দেখতে পারবে।
- কর্মচারী যোগ/বন্ধ ও দোকানের সাধারণ সেটিংস নিয়ন্ত্রণ করবে।
- 'মোট বিক্রি' মানেই 'লাভ' নয়; খরচ ও ইনভেন্টরি ছাড়াই লাভ হিসাব দেখানো যাবে না।

### Ozzyl System Admin
- সব দোকানের তালিকা, Trial/Subscription মেয়াদ, প্ল্যান ও সিস্টেম ম্যানেজ করবে।
- ডিফল্টভাবে দোকানের গোপন বিলের বিস্তারিত দেখতে পারবে না।

## টেকনোলজি
React + Vite + TypeScript, Fastify API, PostgreSQL 18, Docker Compose। একটাই অ্যাপ/এপিআই ডিজাইন, অপ্রয়োজনীয় microservice নয়। টাকা integer poisha-তে এবং বিলের হিসাব সার্ভারে হবে, Browser-এ হিসাব কেবল preview।

## এখন যে ফাইলগুলো পড়বেন
- README.md: সংক্ষিপ্ত প্রধান নীতি
- docs/00-EXECUTIVE-DECISIONS.md: সীমা ও সিদ্ধান্ত
- docs/01-PRD-SCOPE.md: ভূমিকা/ফিচার/অ্যাক্সেস
- docs/02-ARCHITECTURE-ADR.md: কেন এই architecture
- docs/03-DATABASE-TENANCY.md: DB এবং tenant নিরাপত্তা
- docs/04-CHECKOUT-WORKFLOWS.md: শুরু থেকে বিল সম্পন্ন
- docs/08-SECURITY-COMPLIANCE.md: নিরাপত্তা এবং NBR সতর্কতা
- docs/09-QUALITY-TEST-GATES.md: কী টেস্ট হবে
- docs/11-ROADMAP-AGENTS.md: কী ক্রমে agent কাজ করবে
- docs/13-RESEARCH-SOURCES.md: অফিসিয়াল রিসার্চ লিংক
- docs/18-LOCAL-GIT-WORKFLOW.md: লোকাল branch/worktree/test/merge এবং GitHub backup
- docs/19-SECURE-BILL-POST-REFERENCE.md: Post endpoint implementation design
- docs/20-DATABASE-SQL-RLS-BLUEPRINT.md: DB/RLS reference
- docs/21-LOCAL-QA-RUNBOOK.md: লোকাল QA যাচাই

## লোকাল ও GitHub
- নতুন ফোল্ডার: /data/pos/ozzyl-billing-saas
- আলাদা Private GitHub: https://github.com/rahmatullahboss/ozzyl-billing-saas
- GitHub Actions/CI রিপো সেটিংসে বন্ধ (enabled=false), আলাদা কোনো workflow নেই।
- Git branch, worktree, code review, local tests, local main merge—সব লোকাল সার্ভারে।
- শুধু যাচাইকৃত local main GitHub-এ push করা হবে, কোডের ব্যাকআপ হিসেবে।
- পুরোনো NexoPOS প্রজেক্টের কোনো ফাইল পরিবর্তন বা মুছে ফেলা হয়নি।

## পরের কাজ (এখনো শুরু হয়নি)
প্রথমে Owner/Cashier login, তারপর বর্ণনা+পরিমাণ+দাম দিয়ে একটি বিল, PostgreSQL-এ save, পেমেন্ট record এবং receipt print—একসঙ্গে কাজ করানো। এরপর restricted role, রিপোর্ট, SaaS subscription ও QA। **দ্রুত ডেমো দেখানোর জন্য Inventory যোগ করা যাবে না।**

## আইনগত সতর্কতা
সাধারণ বিল প্রিন্ট করে তাকে NBR অনুমোদিত VAT Smart Challan বলা যাবে না। সংশ্লিষ্ট দোকানের VAT/EFD/SDC/PKI নিয়ম আলাদা পরীক্ষা করে নিতে হবে।
