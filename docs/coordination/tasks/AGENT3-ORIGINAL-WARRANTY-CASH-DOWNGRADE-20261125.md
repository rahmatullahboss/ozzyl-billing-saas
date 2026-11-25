# Agent 3 — Original CASH downgrade execution, verified 25 November 2026

## Input checkpoints and exact boundary
- Base Agent 3: `42668a5cf32395e5a815525af1c6efabedee23e3`.
- Merged Agent 2 application: `b49822ca8c4c3061329cd835b7d7e02ddbda8067`.
- This handoff supersedes the prior cash-downgrade HOLD described in the historical Agent 2 application handoff.
- No production migration, deployment, real-world customer disbursement or schema-ledger mutation has occurred; all payment execution proofs are **disposable synthetic PostgreSQL 18 transactions**.

## Executable original money path
Original paid-backed 2000 minor units from a 5000 minor original sale, with replacement selling price 1500:
- Original returned value 5000; releases original unpaid receivable 3000, not a refund.
- Original `EXCHANGE_CREDIT` refund and G10 replacement payment/credit: 1500.
- Original `CASH` refund: 500 (exact actual customer payout).
- Original 038 `confirm_physical_cash_refund` writes one `cash_refund_payouts` receipt, matching same-ID `cash_drawer_events` `CASH_REFUND` entry, immutable audit, and the exact original Cash Shift; 103 `g10_exchange_cash_refund_links` joins it to the original G10 allocation. The original payment-source allocator distributes the 1500+500 against the original real 2000 paid-backed payment.
- Original serial is returned as NONSTOCK; actual new serial is sold and DELIVERED, warranty resolves; old signed EMI cancellation and original invoice adjustment occur in this **same** owner-scoped `ozzyl_app` PostgreSQL transaction. No second LOGIN, settlement authority, financial ledger or independent commit.
- Owner API and React UI require strict quote witness, real OPEN shift ID, physical-payout reference/reason, confirmed physical cash disbursement, signed EMI and durable idempotency. Original receipt recovery verifies cash/drawer/G10 ledger provenance, not just cached JSON.

## SQL candidate order — A00 integration governor
Original protected A00 / Agent 2 SQL must be applied first in a fresh rehearsal after the original 87 registered migrations and frozen candidate dependencies. Agent 3 additions are **unnumbered QA-only**:
1. `agent3_g16_same_tx_funded_cash_downgrade_UNNUMBERED.sql` — original protected G10/physical source successor and 038 same-session CASH command.
2. `agent3_g16_original_cash_principal_bridge_UNNUMBERED.sql` — modifies the original 038 authorization reader solely for a same-XID, claim-locked, paid-backed, owner-authenticated G10 refund split. Preserves original isolated cash executor path.
3. Reapply `agent3_g16_warranty_funded_refund_commit_guard_UNNUMBERED.sql` after the Agent 2 G10 successor, so its exact two-source 038+G10 deferred guard wins. Earlier ordering silently replaced this with an older full-refund-only trigger.
4. `agent3_g16_cash_deferred_guard_role_UNNUMBERED.sql` — scope-aware original deferred guard's NOLOGIN poster proof reads. No ordinary app cash payout INSERT or 038 direct function privileges.

Before numbering/admitting these candidates, A00 must independently review the SECURITY DEFINER/NOLOGIN authority, FORCE RLS, grants, migration governance, conflicting successors, and latest branch state. `scripts/agent3-build-cash-warranty-candidate.mjs` deterministically regenerates the large static first candidate. Do not replace original migrations in-place.

## Actual isolated QA evidence
Command:
```bash
env A00_FUNDED_EXPLICIT_DISPOSABLE_QA=YES node scripts/agent3-warranty-cash-pg18-qa.mjs
```
Verified **EXIT 0**, fresh PostgreSQL18, exact 87-source migration ledger unchanged, 110-candidate rehearsal PASS, disposable container destroyed:
- `AGENT3_FUNDED_DOWNGRADE_REAL_PG18_500_CASH_1500_INTERNAL_COMMIT_PASS`
- `AGENT3_CASH_DOWNGRADE_FORCE_ROLLBACK_PASS` — interruption *after* original 038 cash+G10 writes leaves no orphan payout, refund, drawer, stock, warranty or EMI rows.
- `AGENT3_FUNDED_DOWNGRADE_HTTP_DUPLICATE_CONCURRENCY_ROLLBACK_PASS` — simultaneous identical key, exactly one physical cash ledger entry, replay verifies original receipt; conflicting body with same key returns 409.
- Actual `CASH` refund 500, drawer debit 500, `EXCHANGE_CREDIT` 1500, replacement paid 1500; two genuine original refund records, two payment-source allocation groups, one original G10 cash link, one physical payout, one drawer debit, original serial NONSTOCK and replacement DELIVERED, claim RESOLVED.
- On **same new SQL successors**, existing funded Equal and Upgrade **2/2 actual PG18 COMMIT PASS**; existing zero-backed Equal/Upgrade/Downgrade **3/3 actual PG18 COMMIT PASS**, plus owner, tenant, forbidden app SQL, serial, EMI and rollback regressions.
- `AGENT3_ORIGINAL_CASH_ROLE_ISOLATION_PASS`: `ozzyl_app` is not member of `ozzyl_cash_refund_executor`, cannot invoke original 038 function directly, lacks direct cash-payout INSERT; protected poster is NOLOGIN.
- Focused original + new finance/preflight unit tests **31/31 PASS**.
- `npm run build` PASS, TypeScript PASS.
- Chromium **mock-transport** six preview modes and owner-confirmed cash input pass; **not** a claim of authenticated Chromium actual CASH posting.

## Integration review / release
A00 should review/cherry-pick the coordinated Agent 2+3 implementation (not a second money system), pin a final combined SHA, run actual authenticated Chromium CASH exchange against disposable PG18, admission/release governance, and only then consider deployment. No bank/provider settlement is claimed: CASH was recorded against an original physically funded drawer, with explicit owner attestation in synthetic QA.
