# Ozzyl Billing SaaS — Mobile-first UI Implementation (2026-11-05)

**Existing app:** `rahmatullahboss/ozzyl-billing-saas`, Fastify 5 + React 19/Vite/TypeScript + PostgreSQL. This changes the existing app, not a standalone mockup.

## Visual direction

Four supplied, previously generated Ozzyl mobile billing concepts (deep teal header, mint accents, compact search/scan, product quick cards, white item editor, sticky bottom checkout and navigation) were used as reference. They are *design concepts*, not exact production screenshots.

## Implemented mobile screens

- Shared OZZYL mobile app header, shop/role identity, bottom navigation and full 'আরও' drawer. Owner and Cashier navigation respects existing role visibility (no report/product/store settings shortcuts for cashier).
- **নতুন বিল**: compact deep teal sale header; segmented Search/Barcode input (scanner tab autofocus); horizontal swipeable saved-product cards when available; mobile card-style bill items with editable quantity/price/total; bottom sticky amount + one-tap confirm above bottom nav.
- **ড্যাশবোর্ড, বিক্রির রিপোর্ট, আমার আজকের হিসাব, পণ্য তালিকা, কর্মচারী, দোকান ও বিল ডিজাইন**: consistent mobile header, vertical spacing, touch targets, responsive layouts, accessible navigation.
- Six invoice template choices, print/PDF paper sizes and actual invoice rendering remain present and unchanged.

## Explicit limitations / non-goals

- Product photos in the concept images are **illustrative**: current catalog API has no verified product-photo field. The app uses tasteful neutral package icons, never invented photos.
- The supplied concepts show discount/service-charge and camera-scan affordances, but these do not yet have corresponding verified financial services/APIs; none were added as fictitious working controls.
- Existing payment options are Cash, Manual Mobile, and Manual Bank. Payment verification is not automatic.
- Browser barcode scanning uses the *existing* authenticated product-code endpoint. No native camera permission or device service was introduced.

## Technical design

- `web/MobileAppNavigation.tsx`, `web/mobile-experience.css`: mobile-only shell/navigation and shared responsive adjustments.
- `web/BillingWorkspace.tsx`, `web/billing-mobile.css`: mobile-only search/scan, product card, item editor and checkout presentation.
- `web/main.tsx`: pass existing role/session/view navigation and logout action to mobile shell.
- Mobile bill confirmation invokes the **same** `submit`, money calculator, posting endpoint, shop scope, stock constraints, idempotency key, receipt modal and audit as desktop.
- No PostgreSQL migration, Fastify API change, financial algorithm change, or Hono/Workers migration.

## Browser evidence

Synthetic QA test screenshots (390×844 pixels):
- `docs/visual-evidence/ozzyl-billing-redesign-mobile.png`
- `docs/visual-evidence/mobile-dashboard-390.png`
- `docs/visual-evidence/mobile-reports-390.png`
- `docs/visual-evidence/mobile-history-390.png`
- `docs/visual-evidence/mobile-products-390.png`
- `docs/visual-evidence/mobile-staff-390.png`
- `docs/visual-evidence/mobile-invoice-studio-390.png`

The mobile browser regression verifies tab switch/focus, quantity changes, payment selection, actual posting through existing APIs, receipt, navigation, owner pages, overflow at 390px and 320px, alongside existing cashier and barcode tests.

## Release gates

- React/TypeScript production build: PASS.
- 12/12 Chrome browser tests: PASS.
- Full release verification (unit/API, local isolated PostgreSQL restore, dependency audit) and deployment: record results only after separately executed.
