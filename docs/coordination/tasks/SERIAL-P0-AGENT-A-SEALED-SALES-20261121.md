# Agent A — exact sealed pack sale selection / custody handoff — 2026-11-21

Base: 1a2ee720753e27a2ef364765137f3af497cf0674 (A00 integrated G16 branch).
Fetched main: bf792fff. Agent A prior 80dae369 and Agent B loose custody cf52bde9
are both ancestors of this A00 base. Branch: task/agent-a-sealed-pack-sales-20261121.

## Executable planner slice (not a posting authority)

Extend shared/serial-physical-pack-plan.ts; existing GRN, opening/repacking
and SQL grants unchanged. planExactSerialPackSale takes a server-resolved
selling line ID, exact kind/factor, integer selling quantity and physical IDs,
one complete locked shop/product/location membership snapshot. Returns immutable
groups with original receipt/lot/expiry, selected carton and nested box IDs,
exact original serial unit IDs and normalized serial keys; sale factor equals
actual physical piece cardinality. Duplicate selection between lines, nested
child bypass, wrong factor, missing or foreign membership fail closed.
Uniform reserved/sold packs are unselectable and do not make other packs
unselectable. Mixed-state sealed trees fail closed. selectExactSerialPackHandover
validates complete original groups against remaining allocation evidence,
not arbitrary serial subsets. These functions neither persist invoice
snapshots nor post stock, money, serial state or reservations.

## Shared authority coordination (Agent B, D and A00)

Existing serial_p0_physical_membership_UNNUMBERED.sql rejects *any* custody
transition for a packed serial. Agent B's serial_p0_g16_loose_sale_UNNUMBERED.sql
also requires box_id IS NULL for original SALE, RESERVE, HANDOVER and RELEASE
source verification and deferred conservation. Do not simply drop those guards.
A00/B must coordinate one reviewed forward-only overlay, preserving all loose
proofs, with exact pack-to-invoice group evidence bound to authenticated original
checkout/stock/reservation transaction. Original invoice selling unit, factor
and serial event writer remain authoritative. Shared checkout API and
electronics-serial-canonical.ts are B/A00-owned; no competing writer added here.

Exact interface proposal for review: resolve physicalIds on original checkout
server using planExactSerialPackSale under same sorted product/location locks;
persist the returned group map immutably in the original transaction, then
authorize only its full member group transitions with original restricted
stock event evidence and deferred counts. For handover/release require original
line and group IDs, lock original invoice/reservations, then call
selectExactSerialPackHandover with exact currently allocated units for that line.
A partial delivery means complete group subset, not breaking a sealed carton.
Keep pack membership intact until an independently inspected return/reclassification
authorized by B/D. Never authorize metadata DML for generic app role. No new
stock or serial ledger. SQL guard must independently verify actual source and
complete groups; TS alone is not a security boundary.

Remaining: restricted SQL transition and immutable durable snapshot, checkout
and tracked-order adapter, pack-scan/picker API and shared React/Capacitor UI,
historical invoice presentation, return/inspection/reclassification, authentic
HTTP end-to-end/concurrency/replay/rollback tests and A00 combined acceptance.
Current production flag, schema and data unchanged. RELEASE HOLD for sealed sale.

## Local focused QA

19/19 node tests: six new planner tests plus eight original planner and five
persistence tests. No real HTTP, PostgreSQL or physical Android acceptance for
the new sale lifecycle; previous GRN/open/repack certification is prior evidence
only. No migration registered, no generic role grants introduced. No production
deployment or live schema operation.

## Continuation on A00 d5d7f987 (supersedes planner-only status)

Implemented original checkout/credit-order pack selection, immutable invoice groups,
same-transaction stock and serial custody, whole-pack handover and unpaid
undelivered cancellation. Shared Web/Capacitor React picker supports exact pack
UUID scan; historical invoice/receipt and tracked order print read original groups.
Existing GRN/pack-operation candidate bytes unchanged. No competing stock writer.
Mixed loose/Box/Carton supported; mixed bundle/scale combination fails closed.

Forward-only, UNNUMBERED and NOT ADMITTED candidates, after existing G16/serial
membership/GRN/operations and B loose custody:
1. serial_p0_sealed_invoice_groups_UNNUMBERED.sql
   SHA256 454fe55b81c1c1f6fc3185ff248c60888bdbf67a078c36f600faedc41852ad0a
2. serial_p0_sealed_sale_custody_UNNUMBERED.sql
   SHA256 203c5c57fbaaf4706dae44bcd2e302b20f75df4cd47979ba3d095092b337d315

Original restricted invoice/stock source must already exist in the same
transaction; group pin derives exact box_ids/unit_ids and serial_keys itself.
App role SELECT only for new metadata, FORCE RLS, immutable UPDATE/DELETE
trigger; original NOLOGIN poster owns restricted writer. Deferred whole-group
transition guard and B conservation checks remain. OZZYL_SERIAL_PACK_SALES_ENABLED
defaults off. A00/B review shared canonical/checkout overlay before admission.

QA: private PG18 g16qa loopback 55981, 87 migration ledger rows. Prior this
continuation prerequisite tests G16 runtime 36/36, tracked order 13/13, GRN
11/11, sealed GRN/operation 9/9 and B loose custody 11/11 passed before overlays.
Combined fixture initially refused already-installed GRN, then staged the
remaining three prerequisites successfully; neither live DB nor numbered
migrations touched. Both new overlays installed in private DB.
Final current candidate: authentic Fastify HTTP 8/8 (13 serial physical GRN,
picker and UUID scan, wrong kind/factor/nested/duplicate denial with rollback,
mixed sale and concurrent same-key replay, concurrent competing sale,
reservation/replay/cancellation, partial and full handover and raw-serial
split denial; immutable receipt and original allocated picker evidence).
Focused domain/planner tests 32/32; npm typecheck PASS; git diff --check PASS.

Remaining joint acceptance: delivered-pack return/inspection and reclassification
with B/D; partial cancellation after previous delivery requires canonical financial
settlement with B/C/D, not the unpaid wholly undelivered cancel route. Retain
immutable original invoice group even after independently authorized return.
Return remains fail-closed; do not loosen the guard to simulate acceptance.
Physical scanner/label and Android device UAT, independent A00 combined QA and
admission/deployment outstanding. Release HOLD. A00 owns final integration;
this branch is a proposed shared-file integration diff, not approval.
