# Agent 4 — Pharmacy final combined acceptance continuation, exact A00 07b (2026-11-24)

**Disposition: FOCUSED ORIGINAL POSTING PASS / QA_ONLY / V1 RELEASE HOLD.**
This document is an independent **local runtime acceptance record** for original Pharmacy functionality, not production approval or permission to admit SQL. A00 remains exclusive integration/release authority.

## Frozen source and scope

- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Immutable source: `integration/a00-final-complete-20261122@07b01e16880fc571e7d8bca6214d79d014555330` (verified GitHub head before and after).
- Agent 4 task head `beb5b5dac6937bbf6c4906dc72cc0108b22c0cf7` is fully behind this A00 tip (GitHub compare ahead 0, behind 9); no Agent 4 source replay or second implementation.
- Clean detached test checkout: `/data/pos/ozzyl-agent4-07b-qa-20261124`, created from the exact immutable A00 SHA without changing pre-existing dirty shared A00 work.
- Fresh disposable `postgres:18-alpine`, synthetic `g16qa`, localhost-only `127.0.0.1:55872`; no live, connected provider, signed device, real customer/operator or production database was touched.

## Original SQL and successor order — TESTED, NOT ADMITTED

1. Existing **87 registered historical migrations** applied via canonical migrator; original `schema_migrations` remained at 87 records.
2. Exact byte/SHA256-pinned **110 existing A00 QA candidates** applied with original Agent 4 compatibility runner. Incompatible legacy pharmacy SQL savepoint tested and rolled back.
3. Five **already staged, unnumbered** Agent 4 successors applied in this required order:
   `agent4_pharmacy_g16_claims_UNNUMBERED.sql` →
   `agent4_pharmacy_g16_handover_UNNUMBERED.sql` →
   `agent4_pharmacy_g16_partial_release_UNNUMBERED.sql` →
   `agent4_pharmacy_g16_customer_return_UNNUMBERED.sql` →
   `agent4_pharmacy_g16_owner_expiry_UNNUMBERED.sql`.
4. After that initial 110+5 QA exercise, applied two other staged **QA-only** successors inside one disposable SQL transaction:
   `agent1_g16_one_sided_serial_custody_UNNUMBERED.sql`,
   `agent3_original_cash_payment_reclassification_UNNUMBERED.sql`; the same database then had an effective **110+7** QA overlay.
5. Subsequently applied newly staged `agent3_immediate_cash_method_successor_UNNUMBERED.sql`, after its Agent 3 dependency, to obtain an effective **110+8** QA overlay, with original ledger still **87**.
6. **None** of these test application orders is a finally approved numbered migration admission plan. The 110+7/110+8 cases were sequential overlay tests within the same disposable database, **not a full independent fresh populated migration replay or all-installation historical compatibility certification**. Source and candidate files were not modified.

## Actual executable QA on the pinned 07b source

| Test and exact environment | Result | What was proven |
|---|---|---|
| `npm run build` | **PASS** | TypeScript, original React/Vite built frontend and bundled Fastify API (existing third-party annotation and large-chunk warnings only) |
| `npm run test:pharmacy:source` | **49/49 PASS** | Original medicine source policy, HMS import, FEFO, sale/return attribution and quarantine |
| `AGENT4_PHARMACY_DISPOSABLE_QA=YES AGENT4_PHARMACY_POSTING_QA=YES G16_QA_PORT=55872 node --import tsx scripts/agent4-pharmacy-reservation-compat-pg18-qa.mjs` | **PASS** | 87 historical ledger, exact 110 candidates, five Pharmacy proposals in strict order, legacy incompatible SQL savepoint rolled back |
| `scripts/a00-g16-pharmacy-location-http-qa.ts`, with original Agent 4 posting/return/expiry/concurrency/unit/claimed transfer/supplier/supplier race/destination claim and three recall/race flags, plus original Agent C loss/disposal/supplier flags and `AGENT4_PHARMACY_REAL_BROWSER_QA=YES` | **31/31 PASS** on 110+5 | Real React/Chromium UI handover + inspected partial return into canonical Fastify/PG18; also original claim, FEFO, recall, concurrency, money/COGS |
| Same source, same nonbrowser posting suite on 110+7 overlay | **30/30 PASS** | Original authenticated Pharmacy source remains compatible with Agent 1 one-sided custody + Agent 3 cash reclassification DDL |
| Original A00 whole-lot transfer/quarantine/loss/disposal/paid and damaged supplier-return regression flags on 110+8 overlay | **17/17 PASS** | Original lot movement, immutable receipt, supplier AP offset/receivable, canonical WAC/COGS and replay safety |
| Original 31-case suite, including real React→Fastify→PG18, after all eight successor proposals in the same disposable DB | **31/31 PASS** on 110+8 | Current combined source compatibility and one real React handover/physical-return journey under accumulated QA DDL |

Relevant original security/correctness outcomes:
- Claimed lot whole-transfer dispatch **HTTP 409**, unchanged physical and reservation rows, even when unrelated free stock exists.
- Claimed supplier lot entire return **HTTP 409**, zero new return/AP facts, while unreserved partial return succeeds once and exact original reserved handover posts its own SALE/COGS.
- Concurrent original handover vs unreserved same-lot supplier return serialized without double debit; replay, wrong tenant/actor/original batch and oversell denied.
- Original owner RECALL vs handover race produced exactly one valid physical terminal outcome; original recall→release→quarantine/disposal retained COGS and authority fences.
- Original paid `MANUAL_BANK` **recorded** refund/COGS path tested via authenticated backend; this is internal recording, **not verified external bank money settlement**.
- Original Chrome React case used an authenticated same-origin **browser API POST for checkout**, then actually clicked the React order's HANDOVER, previewed return, and submitted original partial-return UI with original batch quarantine + SALE/RETURN COGS and idempotent replay. This **does not** certify the separate React checkout form.
- Existing original registered migrations, original stock/money journal, RLS, ownership and audit remain the only writers; no synthetic licence constitutes an approved operator.

## Proven migration security P0 (not a Pharmacy functional failure)

The original Agent 3 `g16_adjust_original_cash_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text)` still had effective **PUBLIC EXECUTE=true** in the 110+7 synthetic schema. Agent 6 independently reported this as a least-privilege admission blocker on its R2 review. This broad grant **does not by itself prove an unauthorized transfer** because the function has internal session/owner/tenant checks; nevertheless, A00/Agent 3 must revoke broad EXECUTE in an approved forward-only way and test actual original positive/negative owner paths **before admission**. The separate eight-succcessor stage was not certified to remediate this finding.

## Remaining mandatory release acceptance (NO-GO)

1. A00/Agent 6 must independently approve all-installation read-only installed migration histories, optional alternate-lineage bridge, unique forward numbering, exact body/owner/security-definer/ACL and rollback for **the final complete successor union**. The production ledger observed by Agent 6 had 72 installed of 87 registered, with 15 still pending; that observation is not permission to write.
2. Explicit **new reservation vs simultaneous transfer dispatch / supplier-return** stress in the exact final combined schema remains a narrow concurrency gap. Claimed-lot rejection, supplier-return vs handover race, and recall vs handover race were tested; do not relabel those as the missing case.
3. Final original **CASH/shift plus other paid refund variants** and comprehensive Finance Profit/Loss/reconciliation require Agent 3/Agent 5 independent source-linked acceptance. Current browser case was unpaid, so no actual external refund transfer was proven.
4. Independent clean frozen-final-SHA full checkout UI through original shipment/return, Android emulator/signed native package, physical scanner/BT/USB printer, real pharmacist/legal operator inspection, disposal/segregation and merchant witnessed evidence remain separate external holds.
5. Verify latest automatic paired encrypted DB + private-media R2 recovery applicability and final release rollback only when A00 has admitted the complete planned schema. No manual development backup or any production SQL performed here.
6. No `main` merge, feature activation, production migration/deployment or independent V1 signoff was attempted or authorized by this QA branch.

**A00 handoff:** Existing five Pharmacy SQL proposal bytes and source require **no duplicate implementation**. Focused exact-`07b` original Pharmacy PG18/Fastify and React source is **PASS**, including cumulative 110+8 overlay. Keep `PHARMACY-P0=QA_ONLY / RELEASE_HOLD` until final permission, migration, direct reservation–dispatch race, original payment and real external acceptance gates are closed.
