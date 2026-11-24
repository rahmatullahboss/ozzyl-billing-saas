# Agent 6 — R9: Current A00 69dd / Agent 2 09d, G16 Warranty source and migration dependency QA

**Review:** 24 November 2026, Asia/Dhaka  
**A00 integration source:** `integration/a00-final-complete-20261122@69dd9c38a58f0c61d811af28d75318cb5617e8bb`  
**New Agent2 separate source:** `task/agent2-active-g16-original-posting-20261124@09d0b72f241e7db8acf311b273b1a948a58cd2d8`  
**Decision:** **REAL ZERO-PAID-BACKED WARRANTY 3/3 QA PASS; FULL FUNDED G10 + MIGRATION ADMISSION HOLD / V1 NO-GO.**  
**Owner:** A00 admits, merges and deploys. Agent6 independently verifies migration QA and prepares the dependency package. No source writer or historical migration was edited.

## 1. Delta first and nonduplication

- A00 advanced six commits from `078202fa4bf704398343689b1052f10da1eda169` to `69dd9c38...`. Delta: Agent6 R8 admission inventory, immutable read-only verifier and Agent5 acceptance plan integrated, Agent5 v0.9 independent Pharmacy correction certification, original G16 signed-return-EMI and financial quote source/tests. **No changed A00 SQL candidate or registered migration** in this delta. All **87 original / 110 pinned QA candidates / ten staged A00 successors** remain unadmitted with original exact-source bytes. GitHub byte-blob comparison of the four Agent6 PR #137 content files against current A00 is **4/4 identical**; do not integrate the PR as a duplicate.
- The exact A00 Pharmacy correction remains **one** original `a00_pharmacy_claim_provenance_writer_successor_UNNUMBERED.sql`; do not recreate the older competing Agent6 proposal. Agent5's v0.9 independently tested A00 `078202fa...` with Pharmacy **32/32**, separate whole-lot **19/19**, original real-FK attacker **42501**, 46/46 source-event claim sums and the private NOLOGIN owner graph, all on fresh PG18. **Scoped Pharmacy independent PASS, NOT full V1 release.**
- Agent2 advanced separately from `668a688...` to `09d0b72...` with three files changed/added for actual replacement and warranty resolution, one **additional** QA-only unnumbered warranty resolution SQL, and a real PG18 test. Its current branch still diverges from A00 and has overlapping source/EMI changes. No blind merge or automatic deployment.

## 2. Current 87+110+10 admission inventory is integrated

A00 already contains these **byte-identical** Agent6 source-only artifacts:
- `docs/coordination/tasks/AGENT6-A00-078202FA-MIGRATION-ADMISSION-PACKAGE-20261124.json`
- `scripts/agent6-a00-0782-admission-readonly-preflight.mjs`
- `docs/coordination/tasks/AGENT6-A00-078202FA-EXACT-SHA-ADMISSION-REVIEW-20261124.md`
- `docs/coordination/tasks/AGENT5-V1-FINAL-FROZEN-SHA-ACCEPTANCE-GATE-20261124.md`

Original source hashes were verified earlier for all 87+110+10; that result remains in force because the current A00 compare has no SQL/manifest delta. QA manifest SHA256 `172e0467b0330018886209629897b8146c7dfed335b9b8244aea148780aab7ee`, original registered manifest SHA256 `73d7015a12d86fbf4dd86a09a3751da18d941eec62cdd19dfa1bfae3efadfe53`. Do not rewrite or replace installed rows. Current sole Pharmacy successor SHA256 `9cd5b59198ec86e453394401d7a4c344453b55b06232b3535a8675cab833030e`.

One previously inspected recognized `ozzyl-billing` database has **72/87 installed**, 15 pending canonical 087–101, **zero unknown / zero mismatched checksums**, read-only. **Other production ledgers, especially alternative electronics 087–092 histories, remain uninspected**, so no collision-free actual live admission can yet be assigned. Existing encrypted DB/private media paired R2 log metadata is a dated receipt, **not** a new independent restored release proof.

## 3. Exact new Agent2 dependency proposal — DO NOT NUMBER

New separate machine-readable handoff:  
`docs/coordination/tasks/AGENT6-A00-69DD-AGENT2-09D-WARRANTY-DEPENDENCY-PROVISIONAL-20261124.json`.

Independent recorded, **not admitted**, SQL dependency order after original 110 and A00's ten:

| QA-only sequence | Exact proposed source | SHA-256 | Status |
| --- | --- | --- | --- |
| 1 | `079_g10_non_cash_exchange_allocation.sql` | `dc0f0d48f002c349fba663bc4a9d7edc75e82dc907874bc6e68dab1f769e00dd` | **NOT ADMITTED**; has same bytes as branch's `102_g10_non_cash_exchange_allocation.sql`, neither filename reserves a production migration number |
| 2 | `agent2_g16_warranty_exchange_source_locks_UNNUMBERED.sql` | `9e622a71182e1a2ada3961cc0f088c51b463bdfc5079da9213058922d8f4fb78` | **NOT ADMITTED**, exact claim/GRN source locking |
| 3 | `agent2_g16_warranty_return_commit_fence_UNNUMBERED.sql` | `d01f802d4dffd48377815f78c5a6d0a24746ef6a040ee437a5cfe3adb1f7c107` | **NOT ADMITTED**, original nonstock return with deferred fence |
| 4 | `agent2_g16_warranty_exchange_resolution_UNNUMBERED.sql` | `c47ecd2dbe8efe966ae9e290be57d49b15e3894b55c676f9c545726a13d103d8` | **NOT ADMITTED**, original claim resolution and zero-paid-backed positive commit allowance |

These source files belong to **Agent2's reviewed branch**, not the A00 branch. The old G10 `103_g10_physical_cash_split_evidence.sql`, legacy `agent2_g10_funded_full_return` / `agent2_g10_funded_positive_backing` and the as-yet unimplemented final G16↔G10 claim-scoped money principal bridge remain separate unapproved dependencies **not applied in this specific R9 trial**. The original 103 has top-level BEGIN/COMMIT wrappers; an old test-only derivative did not admit those bytes.

## 4. Fresh independent PostgreSQL 18 test — source composition and real zero-backed business

Local independent scratch source:
- `/data/pos/agent6-mig-review-20261124/agent6-a00-69dd-agent2-09d-dependency-pg18.mjs`, SHA256 `9d028757af1a726bb66898559ffe453c27e7e036ce66ca713e7810a7511fc9a8`.
- `/data/pos/agent6-mig-review-20261124/agent6-agent2-09d-zero-backed-business-pg18.mjs`, SHA256 `10221f3757d922a36969b483151cca9f01af081e1dede53f2efd45acedc9bf84`.

Both runners refuse missing explicit QA opt-in, require Git source pinned to A00's `078202fa` unchanged SQL tree plus the exact latest Agent2 `09d0b72`, use a randomized labelled exclusive `postgres:18-alpine` loopback `g16qa`, require original 87/110 SHA-pinned manifest, check exact Git blob hashes of ten A00 SQL and four Agent2 SQL, and destroy only their own disposable container. This is a **cross-branch hypothetical source co-install** for admission review, NOT final combined A00 source certification.

### Schema/role test — PASS, exit 0, 7.8 seconds

Command: `AGENT6_WARRANTY_DEPENDENCY_QA=YES NODE_ENV=test node agent6-a00-69dd-agent2-09d-dependency-pg18.mjs`.

- Fresh original canonical **87 registered + 110 pinned candidates** apply PASS.
- **Ten original A00 successors + 079 original G10 + three Agent2 warranty SQL** apply inside disposable transaction **PASS**.
- Four original/proposed Warranty `SECURITY DEFINER` functions including `g16_apply_approved_warranty_nonstock_return`, `g16_warranty_exchange_lock_sources`, `g16_resolve_atomic_warranty_exchange`, and `agent2_warranty_zero_backed_commit_ready` owned by `ozzyl_g16_bill_poster`, **no PUBLIC EXECUTE**.
- Six `agent2_warranty_*` constraints validated; deferred `agent2_warranty_exchange_atomic_commit` observed.
- `ozzyl_app`: approved narrow protected functions callable, **cannot direct INSERT `g10_exchange_allocations`**, not a member of `ozzyl_exchange_writer`.
- `SET CONSTRAINTS ALL IMMEDIATE`, transaction rollback, original **87-row checksum ledger unchanged**, disposable container removed.

### Actual original business commit test — PASS, exit 0, 30.7 seconds

Command: `AGENT6_ZERO_BACKED_QA=YES NODE_ENV=test node agent6-agent2-09d-zero-backed-business-pg18.mjs`.

- Independently created another fresh PG18 (loopback `55871/g16qa`), installed immutable original 87 and pinned 110; co-staged exact existing A00 ten and Agent2 four **only in the disposable database**, preserving original 87-row ledger.
- Executed the **actual Agent2 original authenticated Fastify/Postgres test program**, not a mock `scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts`: all original owner/branch/serial/location/EMI boundary groups **8/8 PASS**; source proof and invalid G10 attempts denied/rolled back.
- **Three actual DB COMMITs independently reproduced**:
  - ZERO-PAID-BACKED **EQUAL** PASS: old serial nonstock, original new serial delivered, signed original/replacement EMI, original warranty claim RESOLVED, no refund or G10 credit.
  - ZERO-PAID-BACKED **UPGRADE** PASS: same original physical/EMI/warranty conservation, original operator-recorded MANUAL_BANK additional collection; not an externally verified provider bank settlement.
  - ZERO-PAID-BACKED **DOWNGRADE** PASS: no cash refund owed (original prior payment remained backing a different retained serial), signed original/replacement EMI and claim resolved.
- Readback after transactions verifies exact original serial/stock/COGS/payment/EMI/claim records, no phantom restock or duplicate money, and original 87-row checksum ledger unchanged.
- This is **not** the positive funded single-serial case requiring an actual original paid-backed G10 noncash allocation/refund. The **cross-session `session_user='ozzyl_app'` G16 vs separately restricted G10 login** incompatibility remains real; no generic app grant, `SET ROLE` bypass or second-connection pseudo-atomicity was introduced. The original public ACTIVE guard stays off.

## 5. Independent Agent5 release and migration gates

Agent5's v0.9 reports independently certified the **Pharmacy provenance scope** at exact `078202fa`: 32 original Pharmacy cases + 19 separate whole-lot cases, independent valid-reference 42501 and 46 source events conserved. It is not an Agent5 final V1 certificate. The prepared `AGENT5-V1-FINAL-FROZEN-SHA-ACCEPTANCE-GATE-20261124.md` is already in A00.

For true **admission eligibility**, require all of:
1. Finish and approve the missing **funded** warranty three positive original PG18 commits (equal, upgrade, downgrade) with canonical paired G10 paid-backed exchange credit/refund, actual external money evidence, signed original and replacement EMI, precise serial/COGS, source event, rollback and replay in **one authorized original transaction**. Agent 1/3/A00 review the restricted original principal/role contract and its exact SQL/grants.
2. Source-matched and independent tested final SQL for 079/102, 103 and funded proposals and source locks/return/resolution; no competing implementation, copied grant or migration wrapper. Import only qualified source diffs into A00 and freeze one completed SHA.
3. Inspect **every authorized existing installation's** migration filename/hash sequence read-only, especially alternate 087–092; reserve unique **forward-only** names only after proving every original history, dependency and restore/rollback plan. The 15 canonical 087–101 not installed on the single observed database are not silently present.
4. Independent Agent5 final combined exact SHA source, populated database, authenticated Fastify, customer POS browser/Capacitor Android, serial/stock and money flows, tenant/RLS/definer negative/rollback/replay, applicable paired encrypted DB+private-media recovery and real merchant/operator/hardware checks.
5. **A00 alone** approves/admits, merges to main, enables production flags and deploys after all gates. No live SQL, no premature GO.

**Decision: AGENT6 R9 migration dependency delta RECONCILED / zero-backed warranty genuine commits 3/3 + SQL catalog/rollback PASS, funded original G10 money P0 HOLD, fleet migration admission HOLD and V1 NO-GO.**
