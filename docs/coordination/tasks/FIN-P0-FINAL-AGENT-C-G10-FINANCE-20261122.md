# Agent C — G10 settlement evidence and A00 handoff (2026-11-22)

Status: PARTIAL PASS / HOLD for full G10–G16 integration and release. This is a source/test handoff, not production admission.

## Provenance

- Branch: `task/final-agent-c-g10-finance-20261122`.
- Recovered previous Agent C branch `task/g16-fin-agent-c-settlement-20261121`, base `415f6074`; GitHub comparison established that it includes A00 combined-57 `4bb0c49ccb07d9a1bf2bcb90937f04f18dd6c5e6` and is seven commits ahead, zero behind. Avoided restarting from stale main.
- Runtime fix: `22ddbffa901ab805ce6179023a8e50f6de2b88dd`.
- Exact latest tested source: `48e5c8832fda06fbbf711f0bf2669dee4dcbe3a4`.
- Isolated local worktree; no production or main mutation, no real provider transaction, no new money ledger or numbered migration.

## Delivered change

Canonical exchange settlement now verifies the actual replacement payment row (amount in exact integer minor units, method, row count, identity), rejects missing/excess/duplicate/overlapping collection/refund event references, and persists original event IDs in the idempotent receipt. Older receipts are not altered; client fields are optional for backwards compatibility. Existing canonical return, order, payment, stock and drawer writers remain the financial authority. Added actual authenticated Fastify POST acceptance, not mock authentication: concurrent same-key requests return 201/200 and identical event IDs; a different key cannot post a second exchange, cashier authorization fails, persisted payment and allocation match, and committed receipt readback works.

## Executed verification

- `npm ci --offline --no-audit --no-fund`: exit 0.
- `node --import tsx --test tests/agent06-exchange-atomic-workflow.test.ts tests/agent06-exchange-financial-classification.test.ts tests/agent06-exchange-partial-settlement.test.ts tests/agent06-exchange-preflight.test.ts tests/g10-web-android-client.test.ts`: 40/40, zero failures/skips.
- `npm run typecheck`: exit 0 (runtime fix, unchanged runtime source in test-only successor).
- `git diff --check`: exit 0 before runtime commit.
- `node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only 22ddbffa901ab805ce6179023a8e50f6de2b88dd`: exit 0.
- `node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only 48e5c8832fda06fbbf711f0bf2669dee4dcbe3a4`: exit 0, 60 report matrix assertions; 22 direct-service and 59 authenticated/report subset assertions overlap and are not additive. Real local Chromium and authenticated Fastify routes exercised. Disposable native PostgreSQL 18, canonical ledger 87 registered migrations; unregistered 102 (byte-identical to 079) and 103 atomic derivative staged locally only. Tool command timeout capped at 120 seconds; no production DB used.

Verified synthetic scenarios: original payment 10000, replacement 6000, paired internal credit 5000, actual additional manual mobile collection 1000; total actual collection 11000, no refund or drawer entry from internal credit. Downgrade: 6000 internal and 4000 physical drawer refund. Authenticated POST verifies MANUAL_BANK 1000, one persisted allocation, same-key concurrency, distinct-key denial and receipt readback. Native PG checks include forced RLS and generic-role denial, duplicate/race protection, transaction rollback after original refund or replacement INSERT failure, missing drawer rollback, partial/full return, fractional and discounted quantities, one-poisha remainder, repeated historical partial returns, zero actual differences, report classification, and unknown COGS not converted to zero. Manual channel recording does not establish external provider settlement.

## Scope disposition (19 requirements)

| Requirement | Current disposition |
|---|---|
| 1 Actual collection/payment method | PASS for exercised G10 legacy canonical settlement; ACTIVE integration open |
| 2 Branch revenue/cash | Recovered prior G16 evidence; no new full-combined run |
| 3 Cross-branch sales/fulfillment | Same-line cross-branch financial provenance not newly certified |
| 4 Transfer neutrality | Existing prior physical transfer evidence; no new financial full-matrix certification |
| 5 Immutable physical COGS | Prior protected location evidence; independent split-branch historical cost unresolved |
| 6 Purchase/payable/settlement | Existing prior source; no fresh end-to-end combined certification |
| 7 Partial delivery recognition | Existing owner policy must be preserved; no new combined acceptance |
| 8 Full/partial refund | PASS for tested G10 original return and existing drawer payout; specialized custody cases open |
| 9 Exchange price difference | PASS for tested legacy upgrade, downgrade and zero difference |
| 10 Internal vs actual cash | PASS for tested G10 native PG, receipt, report and HTTP paths |
| 11 Warranty replacement | Financial integration open |
| 12 Damage/disposal/write-off | Combined lifecycle financial acceptance open |
| 13 Credit/due/EMI | Unpaid-original exchange fails closed; complete combined acceptance open |
| 14 Discount/coupon/commission | Discount and rounding tested; unsupported coupon/tax cases remain fail-closed; commission not newly certified |
| 15 Cash shift/counter | Tested original drawer refund, missing drawer rollback; prior G16 shift evidence retained |
| 16 P/L, margin, cashflow, branch reports | G10 tested report matrix passes; full branch/physical-cost accounting remains open |
| 17 Reversal/cancellation/audit | Atomic rollback/idempotent receipt tested; independent non-return payment correction not implemented |
| 18 Duplicate financial posting | Tested G10 exact canonical path, same/different-key races; full system audit remains open |
| 19 Migration/source admission | 102/103 isolated staging only; A00 admission and combined review required |

## A00 action and protected boundaries

The G16 ACTIVE exchange writer remains explicitly denied (`G10_ACTIVE_LOCATION_WRITER_PENDING`); do not remove this guard, broaden privileged login grants, bypass principal verification, or fabricate branch provenance. `returnPartialTrackedOrder` requires the original G16 principal and original location custody and denies G10 split under ACTIVE. Integrate a protected, original-owner atomic path with exact original/return/replacement custody and authorized cash location. Complete specialized MUS/Serial/Warranty/Pharmacy posting and cost provenance against the original authority. Independently validate current combined candidate including cross-branch delivery, purchase/payables, damage/disposal, all discounts/commission/EMI, standalone correction, reports and migration admission. Keep release HOLD until the actual executable gaps and independent certification are resolved.

Previous evidence is retained, not represented as a fresh run: `FIN-P0-G16-AGENT-C-CASH-RACE-COHORT-20261121.md`, `FIN-P0-G16-AGENT-C-LOCATION-VALUATION-20261121.md`, `FIN-P0-G16-AGENT-C-REPORT-PRECISION-UI-20261121.md`, `FIN-P0-G16-AGENT-C-EXCHANGE-CORRECTION-REVIEW-20261121.md`. A00 owns combined integration and source/migration admission. No A00 acknowledgment asserted.
