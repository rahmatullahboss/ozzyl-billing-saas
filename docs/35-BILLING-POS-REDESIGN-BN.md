# Ozzyl Billing SaaS — নতুন বিল পেজ Redesign (2026-11-05)

**Project:** rahmatullahboss/ozzyl-billing-saas  
**Stack:** existing Fastify 5 + React 19/Vite + TypeScript + PostgreSQL  
**Scope:** existing authenticated 'নতুন বিল' page ONLY (presentation + local quick-pick interaction).

## User request and before/after
The earlier page had a large plain barcode field, free-text rows and one checkout summary card. Although the dashboard, landing and invoice studio were redesigned, the billing screen still retained its original form appearance.

Now the billing workspace has:
- Consistent public landing page deep teal (`#123944`), primary green (`#078875`), mint (`#18b99b`) and pale green backgrounds.
- Premium section hierarchy, clear date/draft header, compact product-search field, barcode scanner and quick-add catalog product cards.
- Free-text service rows, saved product selector, quantity increment/decrement buttons, price input, safe row removal and **live per-line totals**.
- Sticky desktop summary with strong total hierarchy, method dropdown and one clear confirm action. Responsive stacked checkout on mobile.
- Availability messaging and safe stock guard on quick-add (backend still enforces stock and financial rules).

## Financial, tenancy and print invariants
- No changes to existing bill submission body, exact integer money totals, invoice numbering, posted invoice immutability, payment methods, idempotency retry, owner/cashier RBAC, or RLS.
- Barcode scan still calls the existing authenticated server API, and stock is deducted only by the existing commit operation.
- No placeholder customer, discount, VAT or payment verification functions were added.
- Existing invoice templates and print CSS remain unchanged.
- No database migration required for this UI-only change.

## Sources
- `web/BillingWorkspace.tsx`: responsive billing components. Renders existing row/payment/stock model and calls existing handlers.
- `web/billing-workspace.css`: scoped layouts and breakpoints.
- `web/main.tsx`: replaces old static section; preserve existing `submit`, `scanProduct`, `chooseProduct`, `update`, `reset`.
- `browser-tests/catalog-print.spec.ts`: quick-add/search and quantity control regression checks.
- `browser-tests/billing.spec.ts`: 390px viewport overflow assertion.

## Evidence
- `docs/visual-evidence/ozzyl-billing-redesign-desktop.png`: synthetic owner shop with catalog item.
- `docs/visual-evidence/ozzyl-billing-redesign-mobile.png`: synthetic mobile owner and empty draft.
- `npm run build`: PASS.
- `npm run test:e2e`: 12/12 Chrome tests PASS on latest integrated local branch.
- `npm run restore:qa`: PASS, 20/20 PostgreSQL metrics and forced RLS.
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.

Note: screenshots were generated from isolated synthetic QA stores, not actual customer accounts. Update merge/push/deployment status only after verified operations.
