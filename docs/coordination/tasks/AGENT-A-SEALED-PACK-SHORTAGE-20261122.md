# Agent A — explicit sealed-pack shortage original receipt

Baseline 9ddc5de979025db02fbd0cd9e9f21794eb2193a6, A00 5970571ef3ced723b8ea40a1689a679e45755021. Candidate 73: sql/candidates/agent_a_sealed_pack_shortage_UNNUMBERED.sql SHA-256 d8411ae4e7dcea146ad68fbfef6554a2c6430700cf2700b945b849bbf0509157 (NOT_ADMITTED). Prior 72 checksums and 87 registered migrations unchanged. Coordinate alongside D's newer  b8f6c5028d1dc8c53c45bf30516c5fd2ef097da0 delivery; no overwrite of unrelated agent work intended.

## Implementation
Owner explicitly supplies damagedShortageRootIds and original receipt evidence. Restricted exact transfer authority validates every original root/member was in FORWARD_TRANSIT on the same original line and exactly partitions all members into nonempty QUARANTINE and LOSS sets; rejects mixed accept/return, partial/incomplete/duplicate roots and unapproved loss. Before ordinary custody application, private bill-poster helper appends immutable TRANSFER_SHORTAGE_OPEN evidence, opens original container identities at physically witnessed quarantine location, detaches exact membership without changing GRN identities. Original receipt lanes move only present members to quarantine; missing remain historical lost without physical location/phantom availability. Existing original loss stock movement, location movements and deferred conservation guard remain authoritative. No new stock or financial ledger or broad ACL. Existing intact sealed/whole loss rules remain unchanged unless exact shortage opt-in. New read capability and owner-only BN/EN UI identify exact forward pack members, witness present serials, require matching root scan and physical evidence, select quarantine destination, freeze same-key uncertain retry. History exposes shortage event at source and quarantine. Old schema explicitly refuses new action.

## Executed
- PostgreSQL 18 fresh 73/73 candidates; 87 registered unchanged.
- AGENT_A_SEALED_SHORTAGE_QA=YES A00_SEALED_TRANSFER_QA=YES A00_SEALED_TRANSFER_ONLY_QA=YES: 3/3 groups, exact missing and quarantine member partition, invalid request rollback, owner denial for cashier, concurrent replay, -1 original loss movement, three physically present members, no transit remainder, subsequent inspected release.
- AGENT_B_WHOLE_PACK_LOSS_QA=YES same transfer flags: 3/3 groups; existing whole carton and box loss, intact transfer and reverse, sibling pack operations preserved.
- Typecheck PASS. New UI browser/hardware acceptance not yet executed. QA fixture synthetic, disposable database only.

## Open
Browser/mobile validation, wider multiple-root and cross-tenant/crash QA, exact financial valuation/write-off and independent security audit/admission. Root physical presence is owner-witnessed, only supported explicit complete root partition (not a speculative recovery of a previously recorded lost item). Damaged supplier return, nonstock salvage, tracked-order mixed-return and pack exchange remain. No main or production mutation.
