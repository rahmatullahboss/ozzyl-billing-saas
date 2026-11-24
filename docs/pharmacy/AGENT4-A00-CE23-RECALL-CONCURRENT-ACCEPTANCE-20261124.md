# Agent 4 — A00 ce23 original pharmacy recall, reservation, relocation, disposal acceptance

Status: **QA_ONLY / NOT_ADMITTED / INDEPENDENT RELEASE HOLD**.
Date: **2026-11-24 (Asia/Dhaka)**.
Repository: `rahmatullahboss/ozzyl-billing-saas`.
Source under test: A00 `ce23d5ac8e71bb4dd02ced0e4c7d33fc68f165be`, obtained by source-first `git fetch origin --prune`; Task Agent 4 branch was clean and successfully fast-forwarded from its already-integrated `e533d7ca0ab7ebd4dac9ce6f072579657e8d2c3b`. A00 `a7df0f9f` had already staged Agent 4's five original QA-only SQL successors, supplier-return source fix and claimed-batch transfer fence. Do not reimplement or re-admit them.

## Scope and source

This continuation adds **test code only** in `scripts/a00-g16-pharmacy-location-http-qa.ts` with three opt-in flags:
- `AGENT4_PHARMACY_RECALL_HTTP_QA=YES` — authenticated owner-only RECALL with existing active original exact-batch claim: deny cashier; owner 201, same idempotency key 200 and same action receipt; no physical debit or money; second independent recall 409; original handover fails and rolls back; original RELEASE clears claim while quarantine remains.
- `AGENT4_PHARMACY_RECALL_RELOCATE_DISPOSE_QA=YES` — exact original recalled lot (3 units, 2 originally claimed) cannot be physically relocated while live claims exist, 409 with unchanged reservation/stock; after original cancellation/release, owner-only original source-to-quarantine relocation succeeds once without global stock change; owner-only disposal posts exact physical decrement and **one original COGS cost event** with no unknown cost; separate cashier requests 403; replay IDs stable.
- `AGENT4_PHARMACY_RECALL_HANDOVER_RACE_QA=YES` — simultaneous original owner RECALL Fastify request versus original reserved order HANDOVER PG18 writer on same product/lot. Exactly one terminal physical outcome, never two: if recall wins, original reserved claim and quarantined lot survive until original RELEASE; if handover wins, original 2-unit SALE event is the only physical debit and recall conflicts. Original stock and outstanding batch claims reconcile.

Existing original G16 custody and billing writers retained. No parallel stock, return, finance, cash or expiry authority. No new migration, permission, manifest, API endpoint or UI implementation in this continuation. The original 87 registered migrations and A00 110 QA-only manifest remain untouched, while Agent 1 one-sided, Agent 3 CASH and Agent 4 five unnumbered successors are still **not admitted** in A00.

## Fresh isolated evidence

- Disposable PostgreSQL **18** on localhost port **55868**, database `g16qa`; `agent4-pharmacy-reservation-compat-pg18-qa.mjs`: **87/87 original migration entries**; 110/110 A00 unnumbered QA candidates applied only to disposable test DB; five staged Agent 4 proposal SQL files applied in original order. No installed production ledger read or deployment.
- Actual authenticated Fastify + PG18 combined pharmacy posting suite with all preexisting Agent 4 flags, `AGENT_C_PHARMACY_LOSS_QA`, `AGENT_C_PHARMACY_DISPOSAL_QA`, supplier/damaged-return flags, and the 3 new recall flags: **30/30 PASS** at A00 `ce23d5ac` source plus the test-only delta.
- Focused recall/relocation/disposal/race suite: **14/14 PASS**, including 3 new cases and 11 unchanged baseline checks.
- `npm run typecheck`: PASS. `git diff --check`: PASS.
- Prior (separate previous source) Agent 4 original stock transfer/supplier-return **17/17**, pharmacy source **49/49**, Chromium relocation **1/1** and Web/API build PASS. These are **reused historical evidence**, not rerun or mislabeled as a fresh acceptance at the A00 `ce23d5ac` head.
- This task's tests are risk-scoped. The **simultaneous handover/recall** outcome is accepted in either valid serialization order, not artificially made to always favor recall.

## Remaining explicit release holds

1. Independent A00 + Agent 5 must rerun newly staged original Pharmacy SQL plus source code at **one frozen final combined SHA** with approved migration numbering, original installed-ledger read-only checks, FORCE RLS, role grants, rollback/idempotency and actual original customer money writer. Agent 1 one-sided physical custody and Agent 3 original CASH finance candidates remain QA-only.
2. Full authenticated **React/Chromium → real Fastify → real PostgreSQL 18** checkout → exact lot reservation → handover → original partial/full physical return + original refund/COGS, including method CASH and branch revocation, remains unproven as one complete browser journey. Current Chromium relocation tests are fixture UI tests, not that workflow.
3. Actual regulated pharmacy operator verification, witnessed stock segregation/disposal, recalled-item buyer communication/provider evidence, Android camera/barcode and physical merchant printer acceptance remain external.
4. Real production database/media backup/recovery and installation-specific forward-only migration ledger remain release blockers.

**No main merge, production admission, live feature flag, release, device or regulatory signoff.** A00 is sole release integration authority.
