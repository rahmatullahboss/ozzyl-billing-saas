# Ozzyl Billing — Global Invoice Maker on Web + Capacitor Android
Date: 2026-11-11 | Status: **OWNER-APPROVED PRODUCT DIRECTION / DESIGN-ONLY, NOT CODE-COMPLETE**

## 1. Product and compatibility decision
- **One product / one React/Vite codebase:** Ozzyl Billing Web and Android Capacitor app expose an Invoice Maker using shared application/domain logic. iOS later via Capacitor. No Flutter rewrite and no separate invoice app.
- Existing public Fastify + PostgreSQL, multi-tenant POS, customer/stock/payment/returns, account/session and invoice template studio remain canonical. **Do not rebuild them.**
- Existing [six template IDs](42-PREMIUM-INVOICE-STUDIO-BN.md): classic, minimal, modern, ledger, blue, emerald. Use renderer/preview infrastructure where compatible; a **POS receipt is not equivalent to standalone commercial invoice**. Do not mutate posted POS invoices or bypass current invoice security.
- Keep existing shop subscription/entitlement policies until a separately reviewed Invoice Pro grant mapping is implemented. This document does **not** assert any Invoice Maker Free/Pro code is deployed.
- User audiences: freelancer, services, small merchant, independent seller, global businesses. English and Bangla in app; independently chosen invoice PDF language and ISO currency.

## 2. Three experiences, one account boundary
| Mode | Entry | Identity/storage | Fiscal authority |
| --- | --- | --- | --- |
| Guest Invoice Free | Proposed public /invoice-maker route on Web and Android home entry | No signup; browser IndexedDB, Android protected local document repository; user-initiated backup/export | **Local convenience documents only**; not POS sales, inventory deductions, verified payments or statutory e-invoices |
| Signed-in Invoice Maker | Existing verified account; proposed authenticated /app/invoices route | Server-side authenticated shop/account scope with explicit role and entitlement checks | Invoice document workflow separate from cash-counter posting |
| Full Ozzyl Billing | Existing /app/billing and owner/cashier workflow | Existing server-authoritative Fastify + PostgreSQL, tenant RLS | Genuine shop sale/payment/stock/audit transaction; **must not run offline** |

Routing labels above are proposals; audit current router and navigation before editing. Mobile back stack, account-switch, language switch and logout must not reveal another tenant or a prior user's guest drafts. Data imported from guest to account requires a user action, validation, deduplication and explicit acknowledgement; **never silently upload customer PII**.

## 3. MVP screen flow
App/Web landing -> [Make Invoice Free] or [Sign in / Billing] ->
1. First-use business profile (business name required, logo/address/email/phone/tax ID optional and editable).
2. Invoice editor: select/create customer (display name required; contacts/address optional in Guest Invoice Maker; **do not weaken existing POS requirement for customer name+mobile**), add service/item rows, descriptions, unit/qty, line prices.
3. Invoice settings: issue/due date, invoice locale, currency, discount, optional tax (label/rate), notes, terms, payment instructions; validate no illegal precision or negative total.
4. Preview: choose allowed template (A4/A5/Letter), English or বাংলা independently from app language; verify PDF line wrapping; Save Draft, PDF/Share or Issue.
5. History: Draft / Issued / Part Paid / Paid / Overdue / Voided; Search, Duplicate, Export; record payments and outstanding according to authorization.
6. Account/Settings: business profile, language, default currency, templates, backup/restore, upgrade if allowed by channel, privacy, deletion and support.

Mobile UX: dominant New Invoice action, compact customer/item editor, sticky total + PDF actions, short initial setup, non-blocking permission prompts, 320px/mobile/desktop responsiveness. Existing POS fullscreen billing page must remain untouched until scoped integration is approved.

## 4. Data model and document lifecycle (proposed, requires schema review)
BusinessProfile{id, owner_or_local_scope, name, contact, branding, locale, default_currency}
InvoiceDocument{id, owner_or_shop_scope, kind=standalone_invoice|quote, status=draft|issued|void, invoice_number, currency_code, currency_scale, issue_date, due_date, bill_to_snapshot, issuer_snapshot, line_snapshot, tax_snapshot, discount_snapshot, shipping_snapshot, exact_total_minor, template_id, language, created_at, issued_at, revision}
InvoiceLine{id, invoice_id, position, description, unit, quantity_decimal, unit_price_decimal, discount/tax rules}
InvoicePayment{id, invoice_id, exact_amount_minor, method, paid_at, reference, created_at, created_by}
InvoiceAudit{id, invoice_id, actor, action, time, idempotency_key, before/after digest}
FeatureEntitlement{subject/account/shop, feature_key, status, effective_window, billing_channel, verified_source, version}

**Implementation constraint:** these are domain concepts, not a command to duplicate existing database tables. First map each field to current bill/customer/print/payment schemas and existing RLS; choose additive migrations only where there is a genuine separate standalone-invoice domain. Existing posted POS invoice snapshots and audited collections are immutable. Standalone invoices must never decrement POS stock or post cash/GL by accident. Cross-tenant read/write, invoice number collision, duplicate issue, duplicate payment and guest import must be tested.

Lifecycle: Local Draft -> Preview -> Issue once -> Record partial/full payments (append-only) -> Void/correct with audit. After issue, never overwrite historical amount, lines or customer snapshot. Issue/retry uses idempotency key; official authenticated sequence is assigned atomically server-side. Offline Guest numbers may be marked LOCAL-/device-generated provisional IDs and **must not impersonate server/legal fiscal serials**. If authenticated issue is offline, queue a draft only; never assert post success before server acknowledgement.

## 5. Accurate global money / tax / locale
- One **ISO 4217 currency per invoice**; shop default is only a prefill. USD, EUR, GBP, BDT, INR, JPY and KWD examples included; respect minor-unit scale (JPY 0, most 2, KWD 3) and locale display.
- Use integer minor units or exact decimal arithmetic for all financial calculations. Quantity may be fractional, so define precision per unit and round each line using one documented currency-specific rounding contract; never JS binary floating-point totals or arbitrary renderer recalculation.
- Server recomputes authenticated issue, discounts, taxes and payments; browser/Capacitor preview is not financial authority. Check arithmetic invariants: sum(lines) - discounts + taxes + shipping = total; paid <= total for standard flow; due = total - recorded paid; payments never unilaterally edit issue amount.
- Do **not** convert currencies automatically in MVP. No cross-currency sum displayed as if comparable; currency-specific analytics require separate totals and no fabricated FX rates. Conversion, if later enabled, requires explicit date/rate/provider snapshot.
- App UI language is independent of PDF language; provide complete English and Bangla keys and correct Bangla glyph shaping in PDF (embedded, properly licensed fonts). Bengali digits are presentational; canonical calculations are locale-neutral.
- Optional generic tax labels/rates and seller-entered tax ID do **not** mean certified VAT/GST/fiscal invoice or jurisdiction-specific e-invoicing. No invented invoice/legal claims. Country-specific rules, tax registration, mandatory fields, government clearance, sequential invoice rules and retention must be separately validated before advertising compliance.
- Date timezone comes from business preference with UTC canonical instant where appropriate, not arbitrary Android locale; due dates are dates, not confused with instant timestamps.

## 6. Free vs Pro proposed product matrix (owner pricing approval pending)
| Capability | Free Guest | Pro (authenticated) |
| --- | --- | --- |
| Manual item/service invoice + totals | Yes | Yes |
| Basic PDF/Save/Share | Yes | Yes |
| Invoice volume | Proposed **10 locally created invoices/month/device**; offline **soft limit**, bypassable on reinstall | Unlimited with verified entitlement |
| Templates | classic + minimal | All existing six |
| Logo/custom branding | Basic business name/contact | Full logo/colors/notes/terms |
| Languages and currency | Bangla/English + choose ISO currency per invoice | Same plus preferred defaults |
| Local draft/history | Yes, device/browser only | Yes with cloud-backed records where implemented |
| Multiple businesses, cloud sync/backup, team | No | **Later phase** after secure server/auth/mobile sync QA |
| Recurring invoice, reminders, analytics | No | **Later phase**; do not market as shipped |
| POS stock/checkout | No (Guest) | Separate existing Ozzyl Billing authorization/subscription, never auto-granted |

Pricing and exact limits are **proposal**, not live offer. A guest/device-local monthly count is not secure licensing; do not use it as payment/accounting authority. Paid entitlements are determined by server-verified billing source (and offline cached UI is advisory only); expired Pro retains accessible historical export under retention policy but blocks Pro-only new writes.

Play Store Android purchase of digital Pro features/cloud productivity services normally requires **Google Play Billing** with server verification and refund/revocation handling unless a formally applicable regional exception is enrolled. Web can use an approved web billing flow; **no Android UI steering to external web checkout** outside permitted program rules. Existing manual platform subscription/receipt approval does not become an automatic Play digital entitlement. The physical-goods POS checkout stays separate.

## 7. Shared implementation boundaries
- Feature module (proposed) shared between Web and Android: InvoiceEditor, InvoicePreview/RendererAdapter, InvoiceHistory, BusinessProfile, MoneyRules, Locale, TemplateAccess, EntitlementRead.
- Adapters: browser IndexedDB/local export vs Android protected storage; browser share/print vs Capacitor share/filesystem/Android print; authenticated Fastify/PG repository vs guest local repository. No new Hono/Workers or separate Flutter app.
- Existing web/InvoiceTemplates.tsx and six-template renderer are integration targets **after actual-code audit**. Do not blindly reuse receipt-only view as tax document or author a second template engine. Existing web thermal printer CSS remains POS-specific.
- Existing server-side customer directory and POS stock/posting remain authenticated tenant-scoped. Guest invoice items are ad-hoc and don't create catalogue stock; standalone invoice is not a POS sale.
- Reuse accessible design tokens, Light/Dark and i18n contracts; no English/Bangla mix when locale switched, including errors, validation, PDFs and empty states.

## 8. Privacy, security and recovery
- Guest data stays local until explicit import/sync. Inform user that app deletion/browser clear can remove data. Provide visible encrypted/appropriately protected export/restore with checksum/schema version, duplicate handling and clear overwrite/merge choice; test new-device restore. Do not promise cloud backups in Free.
- No unauthenticated access to merchant invoices. Enforce server owner/cashier roles, tenant RLS and entitlement at every endpoint; do not leak full shop analytics to cashier or create unsecured public PDF URLs. Share only user-selected PDF.
- Define data retention, delete-my-account and privacy policy; device logs must not contain names/invoice line PII. Sensitive data storage, backups, and third-party analytics must match Play Data Safety.
- Offline mode **only creates/exports guest local documents/drafts**; existing authenticated POS checkout and stock remain online-authoritative (per [offline contract](07-UX-PRINT-OFFLINE.md)).

## 9. MVP acceptance tests
- Web desktop and mobile viewport + Capacitor Android both perform same invoice create->preview->export flow with no extra app code fork.
- 10-item and 50-item English/Bangla invoices; Unicode conjuncts, logo, 2+ page A4/A5, PDF data matches exact preview.
- USD/BDT 2-decimal, JPY 0, KWD 3, fractional quantities, mixed discount/tax, large values and rounding boundaries; invariant property tests.
- Guest offline draft survives relaunch, local export/restore works; offline POS cannot falsely confirm payment; guest import opt-in and cross-user isolation.
- Free quotas/templates cannot grant server Pro; Pro web+Android purchased entitlement and policy validation; expire/refund protects gates while preserving permitted history.
- Authenticated role/tenant isolation, replay idempotency, invoice number uniqueness and append-only payment/void audit with actual PostgreSQL integration tests.
- Android camera/print/share/back/permission tests plus Play submission gates in [Android release contract](CAPACITOR-ANDROID-PLAY-STORE-20261111-BN.md).
- Test outcomes must reference exact SHA and local commands. **Do not mark features DONE on spec merge.**

## 10. Delivery stages
P0: audit existing invoice template + mobile branches and establish stable shared route/domain boundary.
P1: ship **Free web + Android Guest Invoice Maker** with real PDF and local persistence; test English/Bangla + currencies.
P2: authenticated standalone invoice lifecycle, server-side money/RLS, deduplication and manual payment events; integrate with existing roles without POS regression.
P3: Pro templates/branding and server-verified entitlement; purchase systems only after Google Play billing policy review.
P4: optional cloud sync, multiple businesses, recurring invoices, reminders, iOS; **not MVP blockers**.

Owner-facing distinction: **documentation merged != invoice feature implemented != Capacitor app built != Play Store published.**
