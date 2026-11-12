# A00 — Issue #11 latest-main Cash Drawer / Supplier / Authorization QA

Date: 2026-11-12 (Asia/Dhaka)
Repository: rahmatullahboss/ozzyl-billing-saas
**Exact tested current-main source SHA: `68ca81d3cf2f81bffc4e9bb2255b64c893d5faec`.**
Owner: A00 integration and independent test evidence.
**Status: Software regression PASS; real merchant cash/settlement witnessing OPEN; production release HOLD.**

## Owner acceptance is authoritative

On 2026-11-12 the owner explicitly accepted the intended physical printing,
printed barcodes, barcode scanning and repeat-scanning workflow as DONE.
Do **not** reopen those as alleged defects or invent detailed device-by-device
certification for individual models when the owner did not provide it.

## Fresh local PostgreSQL18 actual Fastify + Chromium QA on exact main

**Supplier paid-return and cash-shift native suite**

Command:
`node --import tsx scripts/verify-supplier-paid-return-039.mjs`

Result: **66 PASS / 0 FAIL / 0 SKIP**. Covered source-backed cash
refund, counted close, Owner vs CASHIER and guessed foreign-shop ID,
supplier receipt/purchase draft/paid return, AP offset, credit note,
manual refund-claim vs bank/drawer cash, exact poisha, posted once,
immutable evidence and safe idempotency.

Repeat with browser:
`POSNEXT04_BROWSER=1 node --import tsx scripts/verify-supplier-paid-return-039.mjs`

Result: **66 native PASS again, 2/2 Chromium PASS**, 0 FAIL/SKIP:
1) Owner partially paid supplier return/actual AP offset, credit note,
   recorded-only refund without automatic cash/bank confirmation;
2) Owner supplier/2×25 kg purchase draft, no premature stock effect.

**Cash shift, supplier receiving, refund, tenant boundary suite**

Command:
`POSNEXT03_BROWSER=1 node --import tsx scripts/verify-purchase-receiving-qa.mjs`

Result: **52 Native PASS / 2 environment-gated SKIP / 0 FAIL**,
plus **1/1 Chromium PASS** for Owner open, counted reconcile and close,
with bank cash not falsely attributed to the physical drawer.
Suites include source-payout payout/replay, 18 nested physical refund
checks, direct POST forbidden for cashiers and unrelated shops, SQL
FORCE RLS guard, no bank cash assumption, supplier purchase/returns,
invoice/refund stock, historical exact-money, shared finance reports.

Both trusted wrappers refuse production/remote URLs, create unique
loopback-only PG18 QA databases and restricted cash-refund test
executor roles, apply and replay forward migrations, and drop the QA
databases and executor roles on success. Verified output includes:
`POSNEXT04_039_QA_DATABASE_DROPPED`,
`POSNEXT04_039_QA_EXECUTOR_DROPPED`,
`G01_QA_DB_DROPPED`,
`G03_DISPOSABLE_EXECUTOR_LOGIN_DROPPED`.

The first 66-case rerun is **not 66 additional unique tests**; the
second run adds browser coverage to the same 66 Native cases.
All tests were on disposable synthetic merchants, not the live
production schema and not actual cash handed out.

## Dealer PR #14 source integrity / historical branch

Draft PR #14 is still 517+ commits behind and diverged from latest main.
Its original immutable SQL `056`, `057`, `058` files are
**byte-identical** to latest main; Git blob SHAs:
- `056_dealer_platform_acl_lockdown.sql`: `a6f75b1321a0e8e0d2de755007b1a6b89e1c894b`
- `057_dealer_platform_dedicated_role.sql`: `ce12b762325702a0a3fd13390a56725516a0f08b`
- `058_dealer_verified_identity_lock.sql`: `d6eb82f50e9cd100a1d5c451eacb825d379a2b4d`

Therefore **do not wholesale merge the old PR** or reassign these
migration numbers. Dedicated Agent12 owns new 061–064 identity/security
negative-positive certification; 065 coupon remains a separate guarded
candidate and may not be deployed just because its SQL exists.

## What remains genuinely open

- **CASH01/CASH04:** Real counted opening float, physical cash/reconciled
  counted closing balance, witnessed safe handling of shortage/overage.
- **CASH03:** Real Owner-confirmed cash handout actually paid to merchant
  recipient and independently counted, not just a synthetic API result.
  Recorded-only bank/mobile refunds must not be treated as paid out.
- **SUP01–SUP03:** Genuine real supplier return amount and disputed credit
  note/actual refund date and amount attested by merchant independently.
- **SEC01:** Local test synthetic Owner/Cashier/foreign-shop PASS;
  independent **production** role ACL, exact session issuer SQL boundary
  and final Issue #23 verification are separately blocked under Agent12.
- Exact production migration ledger/role readiness, encrypted DB+private
  media paired restore/rollback and controlled A00 signed release gate.
  Local PostgreSQL and Browser test green is **not** authorization to
  submit a real refund or to release new production schemas.

No production database, payout, settlement, printer, tax, Dealer
activation, coupon redemption or Android release was mutated here.
