# Agent D — G16 stock partial handoff, 2026-11-20

Decision: HOLD / not eligible for release or production activation. A00 admission and remaining workflows required.

Base: 9edbdd88fce13ac362f61c4bb40442ac2ecdcc10. Fetched main: bf792fff7ca4bcc079bc652b1770ef7f2d347340.
Task branch: task/agent-d-g16-stock-completion-20261120.
Executed source commits: 002c1b04c2de1d06d3d9337e9ec72c692eb20831 and bc6f178409ec16f1988467ba4bff74349db6f872.

## Implemented
- Original opening source proof now checks actual persisted matching witness, current authority, original reserve and sale/handover evidence and exact outstanding quantities; no synthetic historical provenance.
- Exclusive per-shop epoch lock solves first-count and certification serialization. Candidate SQL attaches shared original mutation fences; activation requires exact staged proof, currently enabled fences, authenticated owner, and atomic location opening from counted records, with no duplicate global movement.
- Separate activation gate defaults OFF. Clean PCS shops only; historical reservations/location rows and delegated serial/MUS/pharmacy/variant/bundle custody remain fail-closed pending integration.
- Existing unpaid reserve/transfer/handover writer exercised after actual isolated activation, not replaced.

## Evidence
- node --import tsx --test tests/g16-opening-certification.test.ts tests/g16-branch-warehouse-contract.test.ts : 48/48 PASS
- G16_QA_PORT=55886 node --import tsx scripts/agent-d-opening-http-pg18-qa.ts : 10/10 PASS on separate disposable PostgreSQL 18 with 87 original migrations and candidate SQL. Real authenticated Fastify; witness concurrency/replay, authorization and foreign tenant rejection, legacy/shadow original tracked order, gate OFF, missing fence/tampered evidence denial, concurrent activation, source linkage, original reserve/transfer/handover and transit conservation.
- npm run typecheck : PASS; git diff --check : PASS.
- User-supplied prior QA not counted as newly executed. Existing GRN candidate installed in fixture but GRN not exercised on new active path in this run.
- No production migration, activation, deployment or main merge.

## Still required before A00 release
Historical activation of validated existing reservations, full concurrent original-writer/cutover fence stress and all delegated custody integration; owner adjustments, branch cycle-count and discrepancy approval, quarantine/damage/inspected release, full and partial customer return with original sale linkage, exact original GRN supplier return, expiry and release, Agent C paid stock path, multi-location order allocation and cross-branch fulfillment attribution, comprehensive reconciliation, Agent A MUS and Agent B serial integration, operational UI and acceptance chain. A00 must review the unnumbered trigger candidate and register migration only after combined acceptance; no independent production use.
