# Agent 08 — G13 Settlement · Provisional 074 (2026-11-13)

**Source:** `task/agent08-g13-074-main-sync-20261113` based on current GitHub `main`.
**Coordinator:** A00, PR #30 / Issue #25. Provisional G13 number `074` per A00's updated delta prompt. This is **not an authorized production migration**.

## Invariants and trust
- `065_g11_coupon_financial_ledger.sql` is canonical Coupon. **Do not use or install old `065_g13_manual_settlement_reconciliation.sql`.**
- `sql/074_g13_manual_settlement_reconciliation.sql` is NEW, append-only, unregistered in `src/migration-manifest.ts` until A00 confirms sequential 066–073 (including all checksums and actual release readiness).
- Server route and Owner Reports UI are default OFF: `OZZYL_G13_EVIDENCE_ENABLED=1` and `VITE_G13_RECONCILIATION_ENABLED=1` are QA/approved future opt-ins, not general live flags.
- No automatic payment, refund, settlement, payout, bank cash balance or second ledger writer. Original `invoice_payments`, `refund_records`, expense and supplier transactions, original sale dates and cash drawer remain unchanged.
- A bank/mobile entry is **recorded manual payment**, not a provider-verified settlement. All G13 statuses and current responses explicitly state `providerVerified:false`. SHA256 of operator-supplied JSON is an upload fingerprint, **not** independently authenticated provider data.

## Immutable evidence + API
`g13_statement_imports` (batch/provenance/period), `g13_statement_lines` (POSTED, PARTIAL, FAILED, REVERSAL) and `g13_match_events` (MATCH and MATCH_REVERSED) are append-only with FORCE RLS and shop-scoped composite identifiers. Dates, direction, rail, account, reference, amount, failure code and reversal reference remain auditable in exact poisha (string over API, BIGINT DB). Matching links an existing source to one exact same-amount, same-reference, same-direction statement row but never upgrades provider verification.

Partial amounts and failure events remain explicit exception states until independently resolved; **do not guess fees, split deposits, FX, settlement confirmations or create missing payments**. Unmatched references, multiple occurrences of a transaction reference, operator-reported reversals and late duplicates appear in Owner-only exception queue. Correct an erroneous manual match with exactly one append-only match-reversal event, never DELETE or UPDATE the financial source.

Owner-only endpoints under `/api/shops/:shopId/reconciliation/`: GET statements, statements/:importId, exceptions; POST statements, preview, matches, matches/:matchId/reverse. All writes use an idempotency key, shop-scoped source/role verification, row integrity triggers and transactional advisory locking. Duplicate/replay is exactly-once evidence attribution, not once-only bank settlement execution.

## QA and release discipline
`scripts/verify-g13-isolated-qa.ts` **does not register or run 074 on live/schema_migrations**. It guards `127.0.0.1:55492`, creates random disposable PostgreSQL 18 DB, migrates/replays canonical main, then executes standalone 074 DDL only in that disposable DB before G13 focused API/PG tests; drops the DB afterward.
```
npm run typecheck
npm run build
node --import tsx scripts/verify-g13-isolated-qa.ts
OZZYL_G13_CROSS_FINANCE_QA=1 node --import tsx scripts/verify-g13-isolated-qa.ts
OZZYL_G13_BROWSER_QA=1 node --import tsx scripts/verify-g13-isolated-qa.ts
```
No external credentials/webhook/provider verification, no human hardware UAT, no production write.

**A00 integration requirements:** reconcile latest main and PR #30, reserve/approve 074 only after verified canonical 070–073, add 074 last in forward-only manifest, independently run exact combined-SHA PG18/finance/RLS/browser, restored-production-copy migration, encrypted R2 paired DB+private media restore/failback and live-readonly preflight. Do not enable UI until table available. Production remains HOLD while these gates remain open.
