# Agent A — exact inspected member classification of fully received damaged pack

Latest A00 at start of integration: 5970571ef3ced723b8ea40a1689a679e45755021 (71 candidates). Agent A prior mixed immediate refund: 305e7a69bf2d37e0daac5d6e6ad190ab1f93b474. Merge manifest retains original A00 69–71 and Agent A mixed-refund as candidate 72, same checksum. 87 registered migrations unchanged, NOT_ADMITTED.

## New executable delivery
Owner-only authenticated POST `/api/shops/:shopId/inventory-locations/:locationId/classify-quarantined-pack` uses the original unpack and release SQL writers in a single original app-owned transaction. Every member of a fully physically received quarantined root must be independently scanned and classified RELEASE or HOLD. No missing member, alien identity, duplicate, wrong serial or wrong branch destination accepted. Exact pack-root membership is validated against original opening receipt; mismatches roll back opening. Every usable member is released to the authorized same-branch location; held members remain physically stocked at the quarantine location. Existing original app idempotency keys, same-transaction audit, deterministic subordinate request keys and owner/session checks protect replay. No direct stock or serial DML and no new ledger or schema. UI supports scanning root, explicit per-unit serial witness and disposition, destination, confirmation, frozen retry, mobile, BN/EN new controls; exact member details loaded only for scanned root. Max 100 members for combined classification; larger packs continue through original unpack and individual inspection.

Permanent physical disposal remains a separate authorized original G16 executor operation, not inside the app transaction. Initial test confirmed the app role cannot write g16_command_replays. No permission expanded; use existing app idempotency store for mixed classification. Actual disposal of held serial was verified separately. Physical stock changes only on actual disposal, no money automatically posts.

## Native acceptance
- PG18 fresh 72/72 exact candidates, 87 existing migration entries unchanged.
- A00_SEALED_TRANSFER_QA=YES A00_SEALED_TRANSFER_ONLY_QA=YES A00_PACK_QUARANTINE_QA=YES AGENT_A_PACK_CLASSIFICATION_QA=YES: 3/3 scenario groups. Partial missing member, duplicate identity, incorrect witness, wrong destination, cashier denied; unchanged exact custody and balances on invalid requests; parallel same-key replay; usable member released; damaged member held then separately disposed. Existing carton and branch transfer paths included.
- A00_IMMEDIATE_DAMAGED_ONLY_QA=YES AGENT_A_MIXED_LINE_QA=YES: 3/3 groups on combined 72.
- Chromium: g16-quarantined-pack.config.ts 2/2 mobile tests pass (original unpack and new mixed classification; invalid scan/disposition/destination, frozen retry).
- TypeScript passed after UI/source changes.
- QA-only disposable PG18; no live mutation.

## Remaining
True shortage (absent members in a damaged sealed pack) must NOT be recorded as full physical receipt. Split-damaged transit/shortage needs new exact original transfer authority proof with Agent D, not a relaxed gate. Damaged supplier return, nonstock salvage, tracked-order same-line mixed returns, exchange, verified financial valuation and full independent release certification remain open. A00 owns integration and admission; reconcile other agents' newer branches before release.
