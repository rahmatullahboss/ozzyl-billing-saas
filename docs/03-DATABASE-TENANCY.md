# 03 — Minimal PostgreSQL billing schema and invariants
## V1 tables ONLY
control.users(id, email unique, password_hash, status, email_verified_at, created_at)
control.sessions(id, user_id, secret_hash, expires_at, revoked_at)
control.shops(id, slug unique, display_name, timezone, currency, status, owner_user_id)
control.memberships(id, shop_id, user_id, role enum owner/cashier, status, unique(shop_id,user_id))
control.plans(id, code, version, limits, active)
control.subscriptions(id, shop_id unique, plan_id, status, starts_at, expires_at, grace_ends_at, version)
billing.invoices(id, shop_id, invoice_no, cashier_user_id, status posted/voided, original_total_minor, discount_minor, total_minor, paid_minor, currency, issued_at, voided_at, voided_by, void_reason, unique(shop_id, invoice_no))
billing.invoice_lines(id, shop_id, invoice_id, line_no, description_snapshot, quantity DECIMAL(12,3), unit_price_minor BIGINT, line_total_minor BIGINT)
billing.payments(id, shop_id, invoice_id, method cash/manual_mobile/manual_bank, amount_minor BIGINT, reference nullable, recorded_at)
billing.invoice_counter(shop_id primary key, next_no BIGINT)
billing.idempotency(shop_id, action, idem_key, body_hash, result_snapshot, created_at, unique(shop_id,action,idem_key))
billing.audit_log(id, shop_id, actor_id, action, target_type, target_id, before/after_summary, reason, at)
optional control.platform_audit for super-admin actions. All IDs UUID; no tenant/customer financial records in Git.

## No inventory anywhere in V1
No product, sku, stock balance/movement, supplier, purchase, variant, tax EFD certification, expense, due ledger, shifts or accounting chart of accounts. New invoice lines are NOT stock-managed.

## Financial arithmetic
Store money as integer *poisha*; qty exact decimal; unit price minor-unit integer (per billing unit); policy: amount_minor = round_half_up(qty × unit_price_minor) once per line, apply authorized discount, then sum. For unusually fractional units, use decimal arithmetic library, never binary float. Tax profile: simple receipt only unless compliant fiscal integration approved. **Example:** 2.000 × ৳150.00 + 1.000 × ৳75.00 => ৳375.00. Exact integer minor values: 30000 + 7500 = 37500.

## Tenant rules
Every billing row includes shop_id. Primary/unique/foreign keys constrained with shop_id where feasible so a B record cannot reference an A invoice. App checks membership + role + subscription before SQL. RLS enabled/forced with transaction-local shop ID and least-privilege DB role. Set LOCAL app.shop_id only AFTER authenticated membership verification. In pooled connections never use global/session-scoped shop SET. No platform-admin bypass of merchant invoices by default.

## Posting transaction
BEGIN;
1. Validate auth, shop membership, cashier permission, entitlement and payload.
2. Claim (shop_id,'post_invoice', Idempotency-Key) uniquely; same body returns previous stored result, different body conflicts.
3. Lock/increment invoice_counter row to allocate monotonic shop sequence; note sequence may have gaps only if policy explicitly allows cancellation/rollbacks.
4. Insert invoice, immutable lines, matching fully-paid payment record(s), audit and idempotency final result atomically.
5. COMMIT and return response. Printing is separate GET.
Concurrency: bounded whole-transaction retry on 40001/40P01, same idempotency key. Never return invoice if commit failed. Never mutate posted amounts for a correction.

## Void
Owner-only command locks invoice; append void audit and one uniquely-linked reversing effect; status marks voided and reports use posted minus void exactly once. Repeated void same idempotency returns previous result. No DELETE of financial history.

## Future inventory compatibility
Later products table and optional invoice_lines.product_id reference can be added. Existing descriptions/prices/totals remain self-contained, and no retroactive stock deduction for old bills. Product catalog is optional input to a new line, never source of historic invoice truth.

## Indexes
(shop_id, issued_at DESC), (shop_id, cashier_user_id, issued_at DESC), (shop_id, invoice_no), (shop_id, invoice_id). Validate query plans with representative shops.

Source: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
