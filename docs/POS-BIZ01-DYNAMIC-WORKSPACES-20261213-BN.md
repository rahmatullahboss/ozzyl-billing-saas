# BIZ-01 — Business-type dynamic workspace (2026-12-13)

**Owner/Integrator:** A00. **Task branch:** `task/business-type-workspaces-20261213`, based on GitHub Main at task start. **Status at this checkpoint:** VERIFIED_LOCAL, not yet deployed. Existing POS (Fastify, PostgreSQL18, React/Vite, Capacitor) retained; no new checkout, customer, session, inventory or financial engine.

## Delivered scope
- Canonical shop-scoped `business_focus` versioned Owner setting reused. Forward SQL322 after existing Payroll/Expense SQL321 extends CHECK to RESTAURANT and FASHION; existing GENERAL/GROCERY/WHOLESALE/PHARMACY/ELECTRONICS/ONLINE remain unchanged. No automatic migration/backfill to other categories.
- Updated server signup and Google new-shop creation accept optional validated `businessFocus`; legacy clients default GENERAL. Authentication UI input field is not yet exposed (connector blocked edit to SecureAuth); existing settings guide and a general-checkout shortcut allow Owner selection immediately after sign-in. This is a known UX gap, not a claim of finished signup onboarding.
- Read-only `GET /api/shops/:shopId/onboarding/workspace`: Owner/Cashier authenticated current-shop membership and in-transaction active membership confirmation; presentationOnly flag/version. Existing Owner-only GET/PUT business-focus API retains CAS, audit and revocation protections. Login/logout/shop switching resets client preference and cross-device window-focus refresh loads current state.
- Eight bounded profiles (General/Grocery/Wholesale/Pharmacy/Restaurant/Electronics/Online/Fashion) reorder existing desktop/mobile menus. Relevant shortcuts and owner dashboard tiles; compact cashier/owner Billing strip. Secondary modules remain under More Tools; route permissions, subscription/feature flags and cash controls still apply.
- Pharmacy: existing Medicine Master/BDMedData/DGDA review and stock shortcuts; no dispensing/registration/MRP activation. Restaurant: dedicated route reuses owner setting and ticket/KOT panel; ticket panel only appears when independently enabled and server deployment-ready; no automatic kitchen posting, stock movement, invoice or payments. Electronics: warranty/serial; Fashion: existing product variants/stock. Wholesale: suppliers/purchases/orders. Online: existing storefront/orders; no courier/provider implied.
- Restaurant setting/ticket moved from overloaded general Account Settings into the dedicated Restaurant workspace. No duplicate backend or ledger, no financial effects from selecting a business type.
- Native Capacitor uses the same web source; no Android package/signing performed. No new plugin/module licence grants or third-party contracts.
## Verified local
- Business profile, guidance, app routes: 8/8 focused tests PASS.
- Isolated real PostgreSQL18 canonical migration: 308/308 apply plus identical no-op replay after integrating latest Main SQL321; authenticated Fastify 5/5 PASS including new Restaurant/Fashion Owner CAS, active cashier preference, cross-shop/anonymous/cashier-write denial, revocation, original finance/Restaurant flag unchanged.
- Chromium mock fixture: 3/3 tests PASS, including old owner capability settings, tenant switch and new Restaurant→Pharmacy desktop/mobile flow, fullscreen Billing back navigation, reload persistence, cashier limited menu, 390px horizontal overflow absent.
- TypeScript 0 errors; Web/API production bundle PASS with nonblocking existing Rollup/Zod comment and large bundle warnings.
- No production app/schema/merchant migration at this checkpoint.

## Functional boundaries / open after UX release
- Restaurant operational POS is REST-01 scaffold: Kitchen integration/real KOT printing, table service and canonical posting not fully accepted. Owner selection must not turn it on.
- Pharmacy dispensing/FEFO, drug-registration verification and regulated sale-time checks require separate acceptance; Medicine Master remains reference-only.
- Fashion size/color variants and Electronics IMEI/Warranty reuse existing features; capability/license gates still apply. Wholesale dealer route/commission, Online courier/returns and external payments have separate contracts.
- A complete business-type signup selector in the original auth form and physical Android/thermal printer acceptance remain open.
- Owner’s phrase “full system” encompasses business logic beyond this safe presentation release; this change must not be misrepresented as those workflows being complete.
