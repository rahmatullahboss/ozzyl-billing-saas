# Ozzyl Billing — Bangla / English language system (10 Nov 2026)

## Owner-facing contract
- A single **বাংলা / English** preference determines all authored UI labels on web, mobile shell, dialogs, alerts, print previews, receipts, PDFs and exports with authored headings.
- Language can change immediately without logout or loss of an in-progress invoice. Persist the choice per browser; shop/user-specific sync may be introduced only with authorization and tenant isolation.
- **Do not translate merchant-entered product names, customer names, addresses, notes, or transaction history.** Do not alter invoice amounts, database enums, idempotency keys, tenant data, API payloads or audit evidence.
- Always show BDT (৳) and preserve exact integer minor-unit money. English mode uses English labels/numerals; Bangla mode uses Bangla labels with appropriate formatting. Dates reflect Asia/Dhaka while labels use the selected language.
- Never derive financial or clinical state from translated text. Map stable backend error codes to translated UI error strings and preserve a safe fallback.

## Completed in isolated task branch
- Typed translation catalog with explicit Bangla and English copy, persistent React LanguageProvider, accessible language switcher.
- Desktop and mobile navigation, Account Settings and customer statements/dues UI converted to the catalog.
- Credit sale / delivery tracking main UI converted for common actions and balances; finance logic unchanged.
- Unit checks for catalog entries and English-Bangla script isolation; local TypeScript/Vite/API build passed on tested runtime SHA.

## Remaining before any merge/deploy
- Core new-bill BillingWorkspace, scanner/stock errors, quick add, discount, hold/retry, dialogs and post-save flows.
- Landing, login/signup, password security, staff, dashboard, reports, insights, expenses, supplier/purchase, stock/product/catalog, returns and all platform owner/admin screens.
- End-user error/validation copy across frontend and API error-code mappings.
- InvoiceTemplates, thermal receipts, print previews, cash/delivery memos, refund vouchers, POS58/POS80/A4/A5 print, PDF/CSV authored headings, printer setup and hardware self-test.
- Locale-aware numbers/dates across every screen, not only the converted customer module; ensure user-entered text never changes.
- Accessibility: labels, placeholders, tooltips, aria, notifications and modal content.
- Search for **remaining hardcoded UI strings**, add catalog entries, require automated key-completeness/no-language-leak tests.
- Run current local focused typecheck/build, native + browser regression with both languages, with the exact same source SHA. Check login, billing, customer dues, partial payments, deliveries, refunds, prints, mobile app shell and browser refresh.
- Run standard release/backup/restore/production safeguards. Do not promote a partial-language build simply because it compiles.

## Current release status
**IN PROGRESS; NOT COMPLETE; NOT MERGED; NOT DEPLOYED.** Branch: `task/ui-i18n-bn-en-20261110`.
