# Agent D — witnessed historical opening adoption (2026-11-21)

Base: A00 combined candidate d5d7f987, including Agent D 4836d3a8 and A00's other agent integrations. Branch task/agent-d-g16-stock-reconciliation-20261121. Scope: original opening certification and activation only; no new role, migration or stock authority. A00 remains admission owner.

## Implemented
- Adopt intact historical PCS location stock with current independent witnessed counts and original outstanding reservation claims. Validate exact per-location physical/reserved, every claim, prior witnessed CUTOVER, original RESERVE, and original SALE/HANDOVER pair. Reject unsupported prior location event lineage or transfers rather than infer origin.
- Bind exact existing location revisions, claims and immutable location event evidence to the current staged opening digest. Revalidate under original exclusive epoch fence during activation. Adopt existing rows without new CUTOVER or RESERVE postings. Verify canonical global physical and reserved balances.
- Existing clean-opening behavior remains unchanged; default-OFF activation and delegated custody fences remain in force.
- Deliberate scope limitation: no historical transfer, closed reservation history, unproven/imported location, serial/pack/pharmacy identity or unsupported movement adoption. These require independent canonical source certification; no production records are fabricated or relocated. No production migration or activation.

## Local QA
- Focused unit tests: node --import tsx --test tests/g16-opening-certification.test.ts tests/g16-branch-warehouse-contract.test.ts tests/g16-stock-compatibility.test.ts — 56/56 PASS; mocks extended for new historical evidence queries and missing/drift/unsupported history denial.
- Fresh disposable PostgreSQL 18, loopback 55974, baseline 87 migrations plus seven unnumbered original candidates, authenticated Fastify API. G16_QA_PORT=55974 node --import tsx scripts/agent-d-opening-http-pg18-qa.ts — 10/10 groups PASS. Added scenario uses actual clean witnessed opening, original reservation 3 and partial handover 1; explicitly QA-only admin mode reset simulates intact prior location evidence. Witnessed re-certification, stale revision after stage denied, new epoch activation and idempotent replay preserve original movement/event/claim counts; transfer followed by remaining handover conserves global and location stock. No production downgrade API exists.
- Clean opening concurrency, tenant/witness/fence denial and original writer continuation rerun because activation changed. No unrelated UI/Android or backup QA required for this source slice.
- Full acceptance chain not completed; delivered stock returns, quarantine release, reservation expiry, allocation, delegated custody and combined admission remain outstanding.
