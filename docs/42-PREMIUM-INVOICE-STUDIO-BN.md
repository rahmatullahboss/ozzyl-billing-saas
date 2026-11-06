# Ozzyl Billing — International-Style Premium Invoice Studio
Date: 2026-11-06

## উদ্দেশ্য
বিদ্যমান Fastify / React / PostgreSQL billing SaaS-এ প্রিন্ট ও প্রিভিউর ডিজাইন উন্নত করা। কোনো invoice posting, টাকা/কর, database schema, tenant permission বা payment logic পরিবর্তন নয়।

## কী বদলেছে
- A4/A5/Letter-এর জন্য নতুন print-ready premium document hierarchy: branded issuer identity and optional uploaded logo, invoice title/number, issue date, payment status, readable itemized statement, payment method summary, highlighted grand total and thank-you note।
- Existing template identifiers classic, minimal, modern, ledger, blue, emerald অপরিবর্তিত। New display names: Timeless Classic, Nordic Minimal, Midnight Modern, Heritage Ledger, Corporate Blue, Emerald Signature।
- আগের প্রায় অভিন্ন ছয়টি layout এখন ছয়টি দৃশ্যত পৃথক theme। Style differences: centered editorial, whitespace-led minimal, dark bold header, ruled ledger, corporate left accent, soft emerald branding।
- Template Gallery miniature previews আসল invoice hierarchy-এর সঙ্গে মিলিয়ে পরিবর্তিত হয়েছে।
- Studio-তে A4 sample preview default; independent of দোকানের saved default print format; A5/Letter/POS80/POS58 preview দেখা যাবে। Preview switch-এ কোনো database write হয় না।
- POS58/POS80-এর compact monochrome thermal layout আলাদা; রোলের সংকীর্ণ প্রস্থে full-size invoice-এর রঙিন design জোর করে ছাপা হয় না।
- Printed total and payment fields are read-only from saved receipt API. No fake customer fields, tax percentages, discounts, due dates, or payment QR. VOIDED remains distinctly marked।
- Bangla font stack, resilient wrapping, tabular numeric alignment, CSS print-color adjust and page-break-aware rows।

## আন্তর্জাতিক benchmark
- QuickBooks Online: logo, font/colour, layout, visible line-item columns, PDF/print preview.
  https://quickbooks.intuit.com/learn-support/en-us/help-article/customize-forms/customize-invoices-estimates-sales-receipts-online/L57kKA6b6_US_en_US
- Zoho Invoice/Books: template galleries, A4/A5/Letter, margins, header/footer and total styling.
  https://help.zoho.com/portal/en/kb/commerce/user-guide/settings/store-settings/articles/customize-invoice

## QA gate
- Typecheck and production Vite/API build
- Browser: six distinct families; preview A4/A5, POS80/POS58; totals consistent; default preference unchanged after reload.
- Browser: owner branded invoice and print formats.
- Browser PDF: 50 Bengali line items on A4/A5 multi-page PDF, 58mm fixed width, no lost rows.
- Billing, identity, tenant permission and Bluetooth thermal print regression, restore drill, dependency audit.

## সীমাবদ্ধতা
- A4/A5/Letter design ও thermal layout আলাদা, কারণ 58mm রোলে A4 টেবিল shrink করলে লেখা অস্পষ্ট হয়।
- Physical printer এবং printer-driver margins, paper size, cutter-এর বাস্তব UAT প্রয়োজন।
- Future customer details, tax, due date, signature বা QR কেবল প্রকৃত stored fields ও অনুমোদিত billing requirement থাকলে যুক্ত করতে হবে।
