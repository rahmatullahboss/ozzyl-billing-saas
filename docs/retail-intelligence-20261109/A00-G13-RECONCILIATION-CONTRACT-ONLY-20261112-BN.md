# Ozzyl Billing — A00 G13 provider-independent reconciliation preflight

Date: 2026-11-12 (Asia/Dhaka)
Owner: A00
Canonical baseline: GitHub main@3393b878dd77996bfe370c80f556bb0a2e6bf4c7

## Non-posting source integration

Selected only `src/retail/g13-reconciliation-contract.ts` and
`tests/g13-reconciliation.test.ts` from stale historical
`task/g13-provider-reconciliation-agent08-20261111`. The source contains
strict schema for operator-imported **UNVERIFIED** statement rows, exact
integer poisha, direction/reversal identity, owner-reviewed match preview,
manual bank/mobile vs cash rail distinction, cross-date evidence and
an explicitly non-authoritative JSON digest. No external provider
authentication, webhook, payment settlement, ledger posting, fund movement,
cash drawer or payout was added. No production routes were mounted.

A00 hardened direct match preview so invalid decimal, zero or
greater-than-safe-integer legacy money cannot be passed to BigInt or used
as evidence of a matching bank amount. It returns AMOUNT_MISMATCH rather
than throwing or treating malformed data as paid. Exact old candidate's
`sql/060_g13_manual_settlement_reconciliation.sql` is **NOT MERGED**:
canonical main already assigns version 060 to Consent security.
Historical `src/app.ts`, routing, migration manifest and UI branches
were not copied. If a future G13 schema is approved, reserve a fresh
number after the 064 canonical ledger and 065 coupon candidate have
been reconciled against the live applied history.

## Fresh QA and release boundary

- Combined G13/G14 pure tests: **22/22 PASS**, 0 FAIL or SKIP.
- `npm run typecheck`: PASS.
- Build must pass before main source integration.
- No actual Provider API credentials, live user/tenant data, webhooks or
  production payment were used.
- All future runtime acceptance remains OPEN: independent PG18 FORCE RLS
  and immutability, source/payments cross-date authorization, same-key
  duplicate import/match reversal, two-shop OWNER/CASHIER, legacy funds,
  250-statement-row limits, transaction advisory locks and error outcome,
  provider distinction and independent encrypted DB+media restore.
- A manual match must **never** assert verified provider settlement,
  a deposited bank balance, captured cash or a completed refund. Existing
  POS invoice payment/refund/supplier/AP evidence remains canonical.

**Decision:** G13 source-only contract GO; database/route/provider/
finance posting/production activation **HOLD**.
