# Customer Management — 2026-11-06 (Local QA)

## Scope
- Every newly created normal or tracked invoice requires customer name and Bangladesh mobile number. Address is optional.
- Customer directory is shop-scoped with PostgreSQL forced RLS, duplicate normalized phone guard, create, search/paginate, owner edit/archive, owner invoice/paid/due history. Cashiers can search/add active customers, but not view owner-only purchase/due history or edit.
- During normal fast checkout, use phone to find a saved customer; otherwise name and phone create a customer atomically in the same invoice transaction. The usual fully paid and immediate-stock-decrement path remains unchanged. The optional tracked-order path shares this customer directory and keeps its own payment/delivery options.
- The invoice keeps a name, phone and address snapshot even after a customer profile is edited.
- Migration 022 links historical tracked invoices only when recorded phone is valid. No guessing of customers for old ordinary invoices that never stored identity.
- Customer invoices' paid/remaining amounts use existing invoices and payments, not an independent money ledger.

## QA and rollout
- Local PostgreSQL schema migration and role permissions checked using npm run qa:prepare.
- Real local PostgreSQL Customer API tests cover create, duplicate, RLS, owner/cashier roles, invoice association, statement, profile edit and archive.
- Typecheck, npm test and npm run build must pass.
- Real Chrome Customer directory → select customer → normal invoice → print → history scenario passes.
- Deployment to production requires refreshing latest main release candidate, encrypted R2 backup, independent restore, final regression and smoke checks. Do not deploy the feature branch directly.

## User behavior
- Name and mobile required on normal and advanced billing; address optional.
- Existing customer is chosen with a simple name/mobile search from the checkout; no separate page navigation.
- Only owner sees aggregate customer money history. No second ledger or worker.
