# 20 — PostgreSQL DDL/RLS reference (review before implementation)
This SQL is a *design illustration*, not executed, and intentionally excludes foreign-key/migration details that must be generated/tested from exact project schema. Never run in production as-is.

## Separation and roles
control schema stores users, shops, memberships, subscription. billing schema stores invoices/lines/payments. App role MUST NOT own tenant tables and MUST NOT have BYPASSRLS. Migration role kept separately. All financial tables must have shop_id and tenant composite foreign keys.

## Example RLS policy for invoices
```sql
ALTER TABLE billing.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing.invoices FORCE ROW LEVEL SECURITY;

CREATE POLICY invoice_shop_scope
  ON billing.invoices
  FOR ALL
  USING (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
  )
  WITH CHECK (
    shop_id = NULLIF(current_setting('app.shop_id', true), '')::uuid
  );
```
This protects shop boundary but NOT cashier-vs-owner reporting; the API's authorization and row-owner filters are additionally required. An app role with BYPASSRLS or table owner that bypasses policy is forbidden. Missing shop context denies, assuming empty current_setting safely resolves to null. The caller must never set unvalidated shop_id in a transaction.

## Recommended constraint forms
```sql
-- Illustrative composite uniqueness and references
UNIQUE (shop_id, invoice_no);
UNIQUE (shop_id, id); -- for shop-scoped FKs from lines and payments
FOREIGN KEY (shop_id, invoice_id)
  REFERENCES billing.invoices(shop_id, id);
UNIQUE (shop_id, action, idem_key); -- in idempotency table
CHECK (total_minor >= 0);
CHECK (paid_minor >= 0);
```
Add non-null, FK, CHECK and indexes in migration; avoid relying only on app-side validation. For void effects, add uniqueness on (shop_id, original_invoice_id, reversal_kind) to prevent double reversal.

## One request = one transaction
BEGIN;
SET LOCAL app.shop_id = 'validated-shop-uuid';
... enforce membership/plan, claim idem key,
... lock shop counter, insert invoice, immutable lines, payment and audit,
... finalize key result;
COMMIT;
No SQL beyond COMMIT should be necessary to establish correctness. Use safe parameterized queries everywhere. If retrying failed transaction due to 40001/40P01, repeat the ENTIRE command on a fresh transaction with SAME Idempotency-Key. Never retry only INSERT payments.

## Indexing and reports
CREATE INDEX on billing.invoices (shop_id, issued_at DESC);
CREATE INDEX on billing.invoices (shop_id, cashier_user_id, issued_at DESC);
RLS and report query filter must use shop_id, and cashier today query additionally cashier_user_id. Date bounds convert Asia/Dhaka day to UTC, use half-open [start,end) to avoid double-counting midnight.

## Exact money
amount_minor BIGINT for BDT poisha. Quantity DECIMAL(12,3). Use a decimal/money library in TypeScript to multiply quantity and amount and round exactly at documented boundary; JS Number floating-point must not be used to persist authoritative totals. Concurrent and overflow cases get real-PostgreSQL tests.

## Before shipping
Run EXPLAIN ANALYZE under app role, RLS enabled; test malicious app.shop_id set attempt, role owner bypass, staff direct SQL/report access attempts; audit permissions and DB creds. Table owner and elevated platform scripts separated.

Source: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
