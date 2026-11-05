# 06 — Small HTTP API (planning)
JSON /api/v1, HttpOnly Secure SameSite cookie sessions + CSRF on mutating requests, input/output schema validated. No product/inventory endpoints.

## Auth/tenant
POST /auth/register | /auth/login | /auth/logout
GET /me
POST /shops  (verified authenticated owner)
GET /shops/:shopId
POST /shops/:shopId/staff/invites (OWNER)
POST /shops/:shopId/staff/:userId/disable (OWNER)
GET /shops/:shopId/subscription (OWNER)

## Billing
POST /shops/:shopId/bills (OWNER or CASHIER; active plan, Idempotency-Key required)
GET /shops/:shopId/bills/:billId (OWNER all; CASHIER only own bill with safe fields)
GET /shops/:shopId/bills/:billId/receipt (OWNER all; CASHIER only own receipt)
POST /shops/:shopId/bills/:billId/void (OWNER only; idempotent; reason required)
GET /shops/:shopId/me/today-summary (CASHIER or OWNER but only own figures)
GET /shops/:shopId/reports/today (OWNER; cashier optional today aggregate only if explicitly granted)
GET /shops/:shopId/reports/range (OWNER only)
GET /shops/:shopId/reports/by-cashier (OWNER only)
GET /shops/:shopId/reports/export.csv (OWNER only)
GET /platform/shops, PATCH /platform/shops/:id/subscription (PLATFORM ADMIN only, narrow audited payload)

## Example POST body
{
 "lines":[{"description":"চা","quantity":"2.000","unitPriceMinor":1500},{"description":"বিস্কুট","quantity":"1.000","unitPriceMinor":2000}],
 "discountMinor":0,
 "payments":[{"method":"CASH","amountMinor":5000}]
}
Total = (2 × 1500) + (1 × 2000) = 5000 poisha (৳50.00). Server computes; the client is not allowed to supply final amount as truth.

## Success response
201 { "id":"uuid", "number":"000001", "status":"POSTED", "totalMinor":5000, "receiptPath":"/api/v1/shops/.../bills/.../receipt" }
Same key + same body: exact original response, no duplicate. Same key + different body: 409 idempotency_mismatch.

## Errors
401 unauthenticated, 403 forbidden/expired, 404 not found for inaccessible ID, 409 duplicate/mismatch/voided conflict, 422 invalid, 429 rate limit, 503 temporary unavailable. Return machine-readable code + Bangla-friendly display message. Never expose another store's row existence by differing errors.
Pagination mandatory for history; report date limits and SQL index required. Owner-only export safe against formula injection (=,+,-,@ prefixes), UTF-8 BOM if spreadsheet compatibility needed.

## Guard middleware
session -> shop membership -> shop status/subscription -> permission -> resource ownership -> input schema -> command. Ownership checks must include shop_id AND (for cashier GET) creator_user_id; RLS as second layer.

## What NOT to build yet
POST /products, /inventory, /purchase, /suppliers, /expenses, /due-collections, /shifts, /plugins. Keep OpenAPI current as code is implemented but avoid speculative API.
