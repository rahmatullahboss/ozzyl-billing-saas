# Agent B — exact serial partial return, warranty physical repair and historical print

Base: e845609e6830de98d1ed33ac5bb9bbb88dfd6a43 (canonical A00 integration, 36 hash-checked candidates). No migration admission, main merge or production deployment.

## Additional forward-only candidates, in dependency order

1. `serial_p0_g16_exact_partial_return_UNNUMBERED.sql` SHA256 `27845e6383668b96a38042c77fa974a42083854c3e626bf9875c894818c8cdff`
2. `serial_p0_g16_warranty_repair_UNNUMBERED.sql` SHA256 `b43505e4355e63ab9b019dd52aa0c8509adde51530061023a0b5957e8c32a1e5`

Exact original serial handover/allocated identity, repeatable inspected partial return and exact reservation release use existing partial-return stock/finance authorities. Damaged nonstock receipt cannot be resold and does not raise saleable stock. No independent stock or cash ledger. Warranty service receipt and handback use immutable claim and serial event evidence; owner session, original warranty and current custody checked. Repair is customer-owned service custody, not inventory movement. Replacement approval is not fulfillment. Physical replacement/exchange remains gated by the governed exchange implementation and G10 derivative/approval. Nonstock damaged item disposal or separate damaged-customer quarantine/release is not delivered by this candidate. Historical print uses original invoice-specific warranty, serial, and original handover event, not current resale state.

## Actual disposable PostgreSQL 18 QA

Fresh private loopback `55943/g16qa`: original 36 canonical candidates verified, installed the two new candidates in order, 87 installed migration ledger entries unchanged. `G16_QA_PORT=55943 node --import tsx scripts/agent-b-g16-exact-return-pg18-qa.ts`: 16/16 PASS (including new partial/nonstock, repair custody and historical print API groups); `scripts/agent-a-sealed-sales-pg18-qa.ts`: 10/10 PASS; `A00_COMBINED_DISPOSABLE_QA=YES A00_FINAL_COMBINED_QA=YES G16_QA_PORT=55943 node --import tsx scripts/agent-c-g16-partial-return-http-qa.ts`: 4/4 PASS. The earlier invocation without the existing preinstalled-mode flag stopped at duplicate-function setup; correct final invocation passed without reapplying or changing canonical definitions. `npm run typecheck`: PASS; `git diff --check`: PASS.

Shared HTML/thermal print and Web/Capacitor UI implemented; physical printer and native Android device acceptance remain unverified. No claim of production readiness. A00/E must reconcile exact candidate hashes and migration admission; protected authority remains unchanged.
