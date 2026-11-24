# Agent 4 — Original Pharmacy reservation vs whole-lot transfer race (2026-11-24)

**Status:** test-only delta ready for A00 independent review; **Pharmacy focused PG18 PASS; V1 RELEASE HOLD**.
**Repository:** `rahmatullahboss/ozzyl-billing-saas`.
**Immutable tested baseline:** A00 `5a66c2a1dd39b343bba4f447032d5cbe389fbea8`.
**Test-only commit:** `eeda464cc90ff49c0f87b0166fb2fc3c43b057bf` on `task/agent4-reservation-dispatch-race-20261124`.
**Affected file only:** `scripts/a00-g16-pharmacy-location-http-qa.ts` (no production source, grant, finance/stock writer, numbered migration, feature toggle or UI change).
**Ownership:** A00 alone reconciles/merges; no main or production deployment.

## Source-first rationale

The original Pharmacy SQL claims→handover→partial-release→customer-return→owner-expiry five proposals were already staged in A00 and must not be recreated. Existing authenticated tests covered claimed-lot dispatch rejection, supplier-return versus original handover, recall versus handover, and original two-reservation competition. One uncovered targeted race remained: **new reservation competing with an approved whole-lot dispatch of the same batch**. The test extends the original existing G16/Fastify/PG18 QA harness, not the business engine.

The test adds a strict opt-in `AGENT4_PHARMACY_RESERVE_DISPATCH_RACE_QA=YES` nested under the existing `AGENT4_PHARMACY_CLAIM_TRANSFER_QA=YES` and `AGENT4_PHARMACY_DEST_CLAIM_QA=YES`, with `AGENT4_PHARMACY_POSTING_QA=YES`. The GRN/reservation test fixture accepts an *optional* different product ID and catalog name; all existing callers retain their identical defaults. Each of three concurrent original PG18 rounds uses a newly created synthetic catalog product, independent operator-approved test-only product controls, and one exact 3-piece medicine lot. No other lot can satisfy the reservation.

Each round concurrently starts **original authenticated Fastify transfer dispatch** and **original PostgreSQL G16 RESERVE writer** against the same source-lot quantity. Asserts exactly one wins. When reservation wins, original dispatch must return 409 with no transit debit, then original RELEASE and canceled test order allow retry dispatch. When dispatch wins, original reservation must reject, dispatch same-key replay returns the same original outcome. Every round checks original physical source stock, global stock, batch claim and in-transit lineage, and zero **SALE-only** COGS events. Valid purchase/GRN cost events are not incorrectly counted as sales.

**Observed winner sequence on the initial 110+5 and 110+9 runs:** `reservation,reservation,reservation` under genuine concurrent scheduling. **After continuation on the same staged 110+9 union**, a fourth *ordered dispatch-first control* was added: the original dispatch commits, then the original reservation is denied. The four outcomes were `reservation,reservation,reservation,dispatch`. **The dispatch-first control is intentionally ordered, not a genuinely simultaneous race.** Both serial states are now verified but only the reservation-first ordering was observed in the simultaneous tests.

## Exact executable evidence

- Clean isolated detached worktree at A00 `5a66c2a1...`, local-only PostgreSQL `18-alpine`, database `g16qa`, loopback port `55874`. Never touched any live database or existing shared A00 dirty tree.
- `npm ci --no-audit --no-fund`: PASS.
- `npm run typecheck`: PASS after fixture changes.
- `git diff --check`: PASS before final assertion fix; inspect exact final branch diff for review.
- Original historical migrator and five-Pharmacy compatibility runner:
  `AGENT4_PHARMACY_DISPOSABLE_QA=YES AGENT4_PHARMACY_POSTING_QA=YES G16_QA_PORT=55874 node --import tsx scripts/agent4-pharmacy-reservation-compat-pg18-qa.mjs` — PASS with **87 original immutable registered migrations**, the existing cryptographically pinned **110 unnumbered A00 QA-only candidates**, followed by **five already staged Pharmacy SQL proposals in their exact strict order**. Historical `schema_migrations` remained 87.
- After initial QA, applied Agent1 one-sided custody, Agent3 original CASH, Agent3 immediate CASH and newest A00 drawer ACL proposals **in order**, each as an unnumbered disposable DB overlay. This is **110+9 candidate overlay**, not an independently approved forward-only migration numbering plan. Existing ledger stayed at 87.
- Independently checked exact restricted CASH function after A00 ACL: original owner `ozzyl_g16_shift_handover_writer`, `SECURITY DEFINER=true`, `PUBLIC EXECUTE=false`, app `ozzyl_app EXECUTE=false`, dedicated shift writer can execute. This is schema permission inspection only, **not proof of positive/negative original owner/cashier API paths**.
- Original authenticated Pharmacy Fastify/PG18 suite with all existing Agent4 posting/return/expiry/unit/claim/recall/race and Agent C supplier/damage/loss flags **31/31 PASS** at 110+5, including **one new case containing 3 isolated product-level concurrent races**.
- The exact same 31-case suite **31/31 PASS** against the accumulated **110+9** QA overlay, including the new A00 drawer ACL candidate; repeated with fourth ordered dispatch-first control and the same **31/31 PASS**, TypeScript PASS.
- First synthetic fixture attempt found product shop-name uniqueness and was corrected with a unique catalog name; subsequent assertion accidentally included ordinary GRN cost events in a SALE check, and was narrowed to `m.kind='SALE'`. Both were test-harness adjustments. The final source and two full QA runs passed; no original permission, stock, money or transaction guard was weakened.

## A00 acceptance boundary and remaining P0

1. This new specific RESERVE-vs-DISPATCH same-lot race is now **source-backed functional QA PASS** in three real PG18 rounds. It directly executes original writer SQL and original authenticated Fastify dispatch but is **not yet a full original browser-checkout API versus dispatch race**.
2. The latest A00 moved beyond the tested pinned SHA during this task (to `de25b91ebfdd02357c603ba5783a6d177354a2db`; subsequent changes confined to Agent6 review/docs and G10/EMI source/tests). A00 should integrate only qualified test code, then rerun the affected tests on its actual final frozen SHA.
3. Both *simultaneous* serialization outcomes have not been witnessed: three observed concurrent rounds were reservation-first, while the new dispatch-first control was deliberately ordered and completed before invoking the rejected reservation. Additional genuinely simultaneous dispatch-first stress is appropriate but not mandatory evidence already proven.
4. A00/Agent6 still must approve installed-history read-only evidence for all authorized installations, alternate historical lineages where applicable, original RLS/effective grants and unique forward-only migration admission. No unnumbered candidate is a production migration.
5. Agent3/independent QA must verify owner/cashier negative and original drawer/cash refund/shift, actual CASH/other paid refund and reconciled amount movement. Agent2 G10/G16 exchange and cross-module money remain separate admission tracks.
6. Real pharmacist/legal operator, witnessed medicine inspection/segregation, actual Android/BT/USB devices, signed release and merchant physical acceptance **remain external HOLD**.
7. No new manual backups, production SQL, original automatic DB/media changes, feature activation, main merge or release signoff.

**Handoff:** please reuse the original 5 Pharmacy proposals and original writers. The only requested integration is the focused additional test case; preserve existing source and complete independent same-SHA acceptance before release.

## Agent 4 continuation — dispatch-first control and clean PR revision

- Revised original test-only source commit: `9ff73d66e5fb18e0aab5d4210a74e2a9a7aaf72c`. The revised code leaves the initial three concurrent product-level races intact and adds a fourth independent product with original committed Fastify **DISPATCH first** followed by a **denied new G16 RESERVE**. Every case asserts batch/claim, source/global physical stock, exact transfer lineage, idempotent replay or release→dispatch, and no invented SALE COGS.
- Fresh disposable `postgres:18-alpine` localhost `127.0.0.1:55876/g16qa`. Original 87 numbered source migrations preserved, 110 ordered QA proposals and five original Pharmacy successors applied strictly, then Agent1 one-sided and Agent3 original/immediate CASH plus A00 drawer ACL were added, giving **110+9 QA-only overlay**. Effective drawer ACL: dedicated shift-owner, app and PUBLIC execute denied. No production write.
- Actual original authenticated Fastify/PostgreSQL source **31/31 PASS** on the combined QA union, last case with outcome `reservation,reservation,reservation,dispatch`. `npm run typecheck` **PASS**; `git diff --check` **PASS** on the tested local test delta. Do not count 31 as 35 tests: the last existing case executes four internally asserted subcases.
- Tested task worktree source matched GitHub task code before the continuation; this revision is test-only. Latest reviewed A00 at that moment was `de25b91ebfdd02357c603ba5783a6d177354a2db`, with additional EMI source and governance docs after A00 `5a66c2a1...`. A00 exclusively merges the reviewed test-only change, runs relevant final-SHA tests and coordinates independent release gates.
- **All remaining external holds and source-approval boundaries above remain unchanged.**
