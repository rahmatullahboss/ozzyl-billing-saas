# 01 — V1 PRD and acceptance criteria
## Jobs to be done
Cashier: immediately issue a basic bill and provide a printed receipt without understanding products/stock.
Owner: know which staff sold what, totals for any date, paid amounts and audit exceptions without asking cashiers.
Platform owner: onboard shops and control basic SaaS access/trial expiry.

## V1 feature table (minimal)
| Code | Feature | Acceptance |
|---|---|---|
| AUTH-01 | Email + password shop owner, optional Google later | Session safe, reset flow, verified address |
| SHOP-01 | Create one shop after owner signup | Retry doesn't make duplicate shop |
| STAFF-01 | Owner invites/disables cashier; password login | Disabled cashier can't submit/reprint |
| BILL-01 | Quick free-text item/service rows, qty, price | Totals exact, keyboard first |
| BILL-02 | Discount optional per bill, OWNER permission to enable | Server validates and records discount |
| BILL-03 | Fully paid cash/manual mobile/bank tender | Paid amount equals final due; no phantom external verification |
| BILL-04 | Post once, number, time, cashier, tenant, line snapshots | No duplicate on retry; cannot edit posted bill |
| BILL-05 | Browser thermal receipt + A4 fallback, reprint own | Printing never double-posts |
| BILL-06 | Owner-only void reason and linked compensation | Audit remains; reports reverse once |
| STAFF-02 | Cashier sees own today bills/summary only | Cannot enumerate old/all-staff/export |
| OWNER-01 | Owner sees all bills, filters by period and cashier | Totals match authoritative bills |
| OWNER-02 | Owner sees gross billed, net after void, money collected, method breakdown | Do not call revenue 'profit' |
| OWNER-03 | Owner CSV export (CSV injection escaped) | No employee export access |
| SAAS-01 | Trial/active/suspended entitlements + minimal platform admin | Expired new invoice denied server-side |
| LOCALE-01 | Bangla/English, ৳, Asia/Dhaka | Time boundaries correct |
| AUDIT-01 | Store/user/role, actions and denied access logs | Proper record and no secrets |

## Permission matrix
| Resource / action | OWNER | CASHIER | PLATFORM ADMIN |
|---|---|---|---|
| Create/post bill | Yes | Yes | No |
| View own bill/receipt | Yes(all) | Yes(own permitted) | No |
| Today personal summary | Yes(all) | Yes(own only) | No |
| Today all-staff summary | Yes | No by default, optional explicit grant | No |
| Historical all-shop reports | Yes | No | No |
| Exports/date-range/employee analytics | Yes | No | No |
| Void or reverse posted bill | Yes | No | No |
| Staff invite/disable | Yes | No | No |
| Plan/subscription metadata | Own | No | Yes |
| Shop invoice contents | Yes | Own limited | No by default |

## Explicitly deferred
NO inventory; no purchase or supplier; no product catalog or barcode; no shifts; no expense or profit; no customer due ledger; no partial payments; no offline bill; no card collection integration; no automated subscription gateway; no native printer helper. Plan future APIs in docs/12; do not implement them in V1.

## Requirement ambiguities resolved for speed
- 'Cashier can see daily accounts' = today's own count/total only by default. Owner can later enable store-wide TODAY view with explicit permission.
- 'Hishab' = bills and collections, not a full general ledger or cost/profit accounting.
- Fully paid now; customer due later with a separate receivables model.
- One shop/branch per tenant at launch (schema uses branch_id only if really needed; avoid phantom multi-branch UI).

## UAT definition
All owner and cashier workflows pass two-tenant adversarial tests, print tested on actual target browser, no duplicate billing, independent restore and owner signoff.
