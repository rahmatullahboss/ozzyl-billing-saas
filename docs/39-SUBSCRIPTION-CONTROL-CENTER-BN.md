# Ozzyl Billing SaaS — Subscription Control Center (2026-11-05)

## লক্ষ্য
বিদ্যমান Fastify + React/Vite + PostgreSQL SaaS-এ এক পৃষ্ঠায় Super Admin-এর ট্রায়াল, মেয়াদ, চলমান অ্যাক্সেস, বন্ধ/চালু এবং audit পরিচালনা। কোনো স্বয়ংক্রিয় subscription payment charging বা gateway verification নেই।

## নীতি
- নতুন দোকানের ফ্রি ট্রায়াল **প্রাথমিকভাবে ১৫ দিন**; Super Admin ১–৯০ দিনের মধ্যে পরিবর্তন করতে পারবেন। `platform_settings`-ই একমাত্র উৎস: `/api/public-config`, Signup, Landing Page এবং login UI একই সময় দেখায়।
- পুরোনো দোকানের `active_until` এবং ট্রায়াল সময় স্বয়ংক্রিয়ভাবে **পরিবর্তিত হয় না**। পূর্বের renewal audit থাকা দোকান `MANAGED` metadata পায়।
- Fixed: `active_until` অতীত হলে billing ও write operations নিষিদ্ধ; renewal আলাদা অনুমোদিত action।
- Ongoing: ম্যানুয়ালি অনুমোদনের পর `active_until`-এর চেয়ে বেশি অগ্রাধিকার পায়। **Admin disable করলে billing/write অবিলম্বে বন্ধ**; resume করতে explicit action লাগে।
- ম্যানুয়াল renewal তার idempotency key ও existing audit রাখে। Trial-setting ও store-policy update-ও আলাদা unique request key, transaction lock, actor ও কারণসহ audit রাখে।
- `contact@ozzyl.com` default payment/support email; Admin settings থেকে পরিবর্তন করা যায়। গ্রাহকের screen-এ বাকি দিন, ব্যবহারকাল, expiry বা বন্ধের কারণ এবং email CTA দেখায়। কোন automatic debit/payment verification দাবি করা হয় না।
- Super Admin list-এ shop name/email, created date, ব্যবহারকাল, last login, trial granted, status, history; merchant invoices/payment content দেখানো হয় না। Ordinary Owner/Cashier platform APIs থেকে 403 পায়।

## Ops / যাচাই
- Additive migration: `sql/008_subscription_control.sql`; existing shop expiry/financial rows রক্ষিত।
- Local QA: PostgreSQL/api, role isolation, expired access blocked, ongoing/resume/disable, settings idempotency/permissions, public dynamic trial, browser mobile + admin + merchant countdown.
- Restore gate: shop subscription state, platform settings, policy audit এবং settings audit-সহ ২৫টি verified metrics; financial forced RLS।
- Release: main-এ clean merge; pre-release encrypted R2 download/restore; Docker image clean main থেকে build; dedicated Billing migrate; শুধু app recreate; public smoke/readiness/tenant RLS/old admin login; পুনরায় offsite backup/restore।
- Actual payment collection remains manual and must be verified outside the SaaS before granting ongoing/renewal.
