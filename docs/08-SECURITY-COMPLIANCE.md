# 08 — Security, permissions and regulatory caution
## Critical rule: employee is NOT the owner
Hide owner pages in UI AND block owner report/exports in every API. Default deny all operations not explicitly granted; check permission every request (OWASP). Even if cashier changes URL, crafts API call, changes shop ID, opens developer tools or guesses invoice UUID, backend must reject owner data. Cashier can retrieve own today's bill summary; historical and other-cashier invoices denied. Owner-only void and staff control. Platform-admin doesn't automatically gain merchant billing access.

## Auth/security
Unique verified email, password hashed with Argon2id, secure session cookie, CSRF mitigations, rate limits for login, secure reset/lockout policy, password breach checks where feasible, secure logout and instant staff revocation. Google sign-in can be added later, not required for pilot. MFA for platform admin before public onboarding; least privilege access for app/db/backup, no shared employee login.

## Tenant boundary
shop_id on every financial record and composite FKs, app-level membership checks, RLS and FORCE RLS via non-owner DB role, transaction-local shop context. Test role-specific data leaks via reports, CSV, counts, logs, error text and printable receipts.

## Money integrity
No JS number float for persisted money, server calculates, PostgreSQL transaction, idempotency, unique bill sequence per shop, immutable invoices and explicit void audit. Never rewrite original bill to fix cashier mistake. CSV injection protection.

## Logging
Structured audit: actor, shop, action, target, timestamp, request ID, effect. Auth failure, permission denials, void, plan changes, role changes, export, unexpected errors. Avoid PII in logs, never log passwords/secrets/cookies/payment proofs. Access logs protected. Business audit separate from technical logs.

## NBR / fiscal receipt warning
The first version issues **ordinary receipts**, not approved VAT fiscal challans. NBR EFD/SDC/PKI and VAT Smart Challan requirements may apply to covered VAT-registered businesses and vary by category/location. Require business-type and VAT compliance review/approved device/software before enabling certified fiscal use. Never advertise NBR approval or silently represent this receipt as a Mushak 6.3 smart challan.

## Local security gate
No known critical auth/tenant leak, role/bypass or money-integrity bug; separate pen-test review on demo tenant before any real merchant data.

Sources: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html ; https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html ; https://www.postgresql.org/docs/current/ddl-rowsecurity.html ; https://nbr.gov.bd/regulations/gos/vat-gos
