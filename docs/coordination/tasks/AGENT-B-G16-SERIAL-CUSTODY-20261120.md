# Agent B — G16 serial custody: loose-piece original lifecycle candidate

Status: partial implementation, full lifecycle HOLD. Base: 9edbdd88fce13ac362f61c4bb40442ac2ecdcc10 (A00 restricted serial loose GRN acceptance). Isolated task branch: task/agent-b-g16-serial-custody-20261120. No main merge, feature activation, production migration or deploy.

## Executable scope

- Reuse original GRN, sales, stock, tracked order, invoice, payment and warranty writers; no new authority table.
- Candidate `sql/candidates/serial_p0_g16_loose_sale_UNNUMBERED.sql` verifies same-transaction original location and stock movement evidence, exact loose membership, serial state transitions, deferred global/location physical and reserved serial conservation, and exact reservation claims. Unsupported serial transfer, adjustment, return and other movement types remain blocked. No direct app metadata DML grants.
- Existing canonical allocation adapter fails closed in G16 ACTIVE without candidate guard; existing serial-options endpoint requires explicit source location and original authenticated branch grant for AVAILABLE serials.
- Existing `g16_tracked_order_UNNUMBERED.sql` permits serial tracked orders only with the candidate guard present. This shared candidate change is submitted for A00 reconciliation, not numbered or registered.
- Acceptance: two-location authenticated GRN, exact loose immediate sale, replay, same-IMEI concurrent sale, wrong-location/missing serial rollback, unpaid reserve/cancel, partial/full handover, original warranty activation and tenant/grant/session isolation. Unsupported movement negative is a dedicated-role SQL denial, not a successful transfer test.

## QA evidence

Disposable PG18 container ozzyl-agent-b-custody-qa-20261120, loopback port 55897, g16qa; canonical migration ledger 87. Apply existing G16 runtime, tracked order, A00 combined candidates, then the restricted loose GRN candidate using the baseline QA scripts; the Agent B script applies its new candidate and updated tracked-order candidate to the isolated database. Never apply to production. Fresh application results before Agent B additions: G16 Finance/runtime 36/36, tracked orders 13/13, restricted loose GRN 8/8, combined candidate DDL/RLS pass. Original unchanged A00 evidence (not rerun): GRN 11/11, focused 34/34 and ACL 3/3.

New exact code QA:
- `env G16_QA_PORT=55897 node --import tsx scripts/agent-b-g16-serial-loose-sale-pg18-qa.ts` — 10/10 PASS.
- `npm run typecheck` and `npm run build:api` — PASS.
- `node --import tsx --test tests/electronics-serial-domain.test.ts tests/serial-physical-quantity.test.ts tests/serial-physical-pack-plan.test.ts tests/serial-physical-pack-persistence.test.ts` — 26/26 PASS.
- `git diff --check` — PASS.

## Integration dependencies / remaining gates

Agent A: final compatible pack membership contract needed. Current metadata guard preserves immutable original location; do not infer current location, relax that guard or create a competing serial ledger. Sealed Carton/Box, opening/repacking, transfer transit/receipt/shortage/quarantine and sealed sale remain uncertified. A00 must resolve original provenance versus current custody and maintain exact pack membership.

Agent C: fetched task/g16-fin-agent-c-20261120 at 0e0e3fa3 (paid tracked/handover collections). Agent D: fetched task/agent-d-g16-stock-completion-20261120 at 002c1b04 (opening witness and reservation lineage). Neither integrated into this task or claimed jointly tested. Coordinate through A00 for return/refund settlement and physical return, supplier return, adjustment, quarantine/inspection and replacement exchange. Re-test combined authentic HTTP and exact serial/global/location conservation, including concurrency and replay, before allowing each operation. No direct main merge.

Web and Capacitor: the server picker now requires explicit source location for ACTIVE serial goods; existing Web checkout does not yet pass that location. A00 coordination is needed for shared checkout UI, scanner, bilingual labels and historical invoice/warranty acceptance. The existing warranty activation is verified for the limited slice, not warranty repair/replacement lifecycle or historical print parity.

Full GRN → reserve → transfer → sell → partial delivery → return → refund → warranty → replacement is NOT accepted. Keep all unsupported operations fail-closed. A00 independent security, migration and combined executable review are outstanding.
