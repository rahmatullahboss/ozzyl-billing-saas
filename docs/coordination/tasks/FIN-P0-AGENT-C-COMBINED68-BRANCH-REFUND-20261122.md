# Agent C — combined 68: original immediate refund revenue attribution

Status: partial PASS, combined G10/G16 release remains HOLD. Previous Agent C `d6b396e9` integrated A00 `1c6405fd` (combined 68), clean merge; runtime/test candidate `a2a5204a992f0d4d424805ad7f0a66eda58d84b3` pushed. No numbered migration, secondary ledger, main merge or production transaction.

## Delivered

`g16FinancePeriodTx` now includes the original ordinary (non-tracked) full-refund event in `RETURN_CREDIT`, using immutable original issue branch and qualified canonical refund amount/date. It only includes terminal fully paid full refunds; excludes tracked returns and internal `EXCHANGE_CREDIT`, so existing tracked credit is not double-counted. Actual refund method and recording branch remain separate financial events. Historical unknown branch remains unattributed. No new financial writer.

Actual authenticated Fastify `/bills` sale and `/bills/:id/refund` scenario verifies 100 minor issue and 100 original branch credit, 0 other-branch credit, 100 bank refund in the other branch, correct shop credit and same-key replay/distinct-key rejection. Historical ordinary refund fixture on the Dhaka cutoff independently proves the same attribution.

## Fresh local QA

- PostgreSQL 18 disposable `55883/g16qa`: exact manifest 68/68 applied, registered migration ledger 87 unchanged. First attempted container port 55987 already occupied; did not reuse or modify the existing service. New owned disposable container used instead.
- `env A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55883 node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts`: PASS.
- `env A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55883 node --import tsx scripts/agent-c-g16-finance-period-http-qa.ts`: 11 completed scenario groups PASS, including newly added actual immediate POS refund scenario. Optional G10 ACTIVE denial not requested in this run; fixed summary so it doesn't count skipped optional path. Historical cutoff, location custody, tracked return, verified margin, MUS Box and correction review all pass.
- `env A00_COMBINED_DISPOSABLE_QA=YES A00_FINAL_COMBINED_QA=YES G16_QA_PORT=55883 node --import tsx scripts/agent-c-g16-refund-allocation-http-qa.ts`: 7/7 PASS, same-shift concurrency/close, canonical allocations and original COGS.
- `env A00_COMBINED_DISPOSABLE_QA=YES A00_FINAL_COMBINED_QA=YES G16_QA_PORT=55883 node --import tsx scripts/agent-c-g16-supplier-cash-http-qa.ts`: 4/4 PASS, original supplier payable cash/refund, concurrency and cross-branch.
- Initial allocation/supplier invocations omitted existing `A00_FINAL_COMBINED_QA=YES`, so tried reapplying installed DDL and correctly failed with duplicate function/column. Correct combined mode verified installed writer and passed. No schema guards weakened.
- Node focused regression 32/32, TypeScript and diff checks PASS (before latest test-only extension; extended script exercised against native PG18). Prior G10 legacy exchange runtime evidence remains from `48e5c883`; not a fresh ACTIVE exchange acceptance.

## Remaining protected owner dependency

G16 ACTIVE exchange still requires a coordinated original-authority design: current original G16 actor helper admits exact `ozzyl_app` or G16 executor session, while current partial return owner function demands `session_user=ozzyl_app` and validates refund method only CASH/MANUAL_BANK/MANUAL_MOBILE. G10 executor is independently restricted to app/exchange writer and optional cash executor grant. Do not remove the ACTIVE denial, broaden session roles or interpret internal credit as real payment to bypass these constraints. Need A00, stock/serial/warranty and finance owner joint design/admission for protected atomic exchange. Independent payment correction posting, special-custody returns and replacement finance, same-line cross-branch fulfillment, independent split cost pools, pharmacy lifecycle and 102/103 migration admission remain open. Real provider settlement/device evidence not asserted. Evidence is pushed for A00; no independent acknowledgement or production admission claimed.
