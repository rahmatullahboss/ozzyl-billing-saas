# Agent A — same-line mixed-condition original immediate refund

Base: A00 combined-68 (1c6405fde30715fdc7752ca84b900695e7c54e05), Agent A location-custody fix (1d3ac627fa19e96688c045696ccd3d1d09c45fbe).

## Executable delivery

Candidate 69 (QA-only, NOT_ADMITTED): `sql/candidates/agent_a_immediate_mixed_condition_refund_UNNUMBERED.sql`, SHA-256 `6c903a5efb1e6b717fae444bfbe8f003f4eb6ec008387d9e38d8f35381af7a24`. Apply after candidate 68; retain existing candidates, roles and 87 registered migration checksums. No new inventory or cash ledger, no new role grants. Original full-refund writer and its exact whole-pack and completion guards are retained and extended. Existing all-intact/all-damaged paths remain supported.

In one original refund line, both intactSealsInspected=true and damagedPackSerialNumbers specify mixed conditions. All original pack IDs are required; every damaged group must have ALL its serial keys witnessed, no partial group, duplicate or alien key. Remaining groups must have intact seals inspected. The original immutable refund record is written once. The existing reversal movement posts only intact base units. The same g16_immediate_refund_lines receipt retains exact restored unit IDs, distinct damaged unit IDs and damaged keys; damaged units transition to RETURN_NONSTOCK and may be held/disposed with original receipt proof, without a second financial movement. Existing serial/stock conservation and deferred completion guards still apply. The UI gates on schema readiness, collects the physical condition and serial evidence, and freezes exact retry payload. Audit identifies mixed lines separately.

## Native QA observed

Disposable PostgreSQL 18 fresh install: 69/69 candidate SQL, 87 unchanged.
- AGENT_A_MIXED_LINE_QA=YES A00_IMMEDIATE_DAMAGED_ONLY_QA=YES: 3/3 scenario groups, including seven invalid requests rolled back, concurrent idempotency replay, one reversal, exact good/damaged serial states, nonstock hold/disposal and later intact opening.
- A00_IMMEDIATE_DAMAGED_ONLY_QA=YES A00_IMMEDIATE_DAMAGED_PACK_QA=YES: 4/4 legacy regression groups.
- A00_SEALED_TRANSFER_QA=YES A00_SEALED_TRANSFER_ONLY_QA=YES AGENT_B_WHOLE_PACK_LOSS_QA=YES: 3/3 transfer/loss groups.
- Chromium agent-a-immediate-refund.config.ts: 3/3, 390px mobile including mixed condition invalid counts and frozen unknown-commit retry.
- TypeScript: PASS. Initial ACL defect corrected without broadening helper execution. Separate QA runs avoid the existing per-route rate limit.

## A00 / Agent B/C/D

Coordinate candidate manifest append with parallel candidates; this is the exact Agent A branch order, not mandatory final A00 numbering. G10 owner must verify COGS/reporting for partial physical reversal versus full money refund, no duplicate write-off. Agent B must preserve serial transition guards when integrating new warranty candidates. Agent D must preserve transfer/loss and original location proof. Remaining: partial damage/shortage within a single physical pack, supplier return from damaged custody and salvage, tracked-order same-line mixed condition and pack exchange, full integrated crash/reprint/cross-tenant/release acceptance. Production unchanged; no admission or deployment.
