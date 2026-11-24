# Agent 4 — Pharmacy original supplier return vs active batch claims (A00 b740)

Date: 2026-11-24, Asia/Dhaka. Status: **QA_ONLY / NOT_ADMITTED / INTEGRATION HOLD**.
Repository: `rahmatullahboss/ozzyl-billing-saas`.
Working branch: `task/agent4-canonical-pharmacy-20261123-gpt6`.
Task parent: `b2b39551eacbf28f967979ababbd2cda8d1423a3`.
Fetched A00 integration: `b740d555d9bb59590420d12a2344160416065fb3`.
Fetched main: `24c48d494febcead61702c797c086e1fa6accb2c`.
A00 remains the only final integrator; do not independently merge main/A00 or deploy.

## Source-first finding and exact change

Existing original `src/retail/purchase-routes.ts` owns supplier return, immutable payable credit, original WAC/COGS posting and idempotency. Agent 4's five existing unnumbered original G16 batch-claim proposals are reused without new stock or money authority. Separate `pharmacy_g16_lot_locations` / `pharmacy_g16_transfer_evidence` legacy objects remain superseded.

A local authenticated Fastify/PG18 negative test exposed HTTP 500 `G16_PHARMACY_LOCATION_CONSERVATION_REQUIRED`: a GRN original lot with 5 physical pieces and one active original G16 reservation could be entirely returned by the owner because global product unreserved stock from unrelated lots was sufficient. The canonical physical verifier rolled back correctly, but the API surfaced an internal error.

Patch in the existing original supplier-return API preflight, after the original catalog product `FOR UPDATE` serialization lock: conditionally check for the Agent 4 `pharmacy_g16_batch_claims` view; when installed, limit the exact original batch source query to `saleable_pieces - SUM(exact_original_batch_claims) >= returnBaseUnits`. When not installed, retain the current original source quantity check. Insufficient original-batch free stock now fails 409 `PHARMACY_SUPPLIER_RETURN_SOURCE_CHANGED` and rolls back supplier credits/stock. This check is advisory fail-closed preflight; the existing restricted original stock writer/COGS/A/P remains authoritative. It neither bypasses finance permissions nor adds stock tables or ledger entries. Same product lock serializes the concurrent reservation and supplier return.

**Files changed**
1. `src/retail/purchase-routes.ts` — original authenticated owner supplier-return preflight.
2. `scripts/a00-g16-pharmacy-location-http-qa.ts` — opt-in same-source lot negative/positive, replay, owner handover, simultaneous supplier-return/handover, and destination-active-claim transfer coverage.
No SQL proposal content or canonical A00 schema-manifest change in this continuation.

## Actual fresh QA evidence (local, non-production)

PostgreSQL 18 disposable loopback `127.0.0.1:55867`, database `g16qa`. Original registered 87 migration rows, SHA-verified original A00 110 QA-only candidates, then previous five Agent 4 QA-only proposals in source order; no production candidate admission.

- `AGENT4_PHARMACY_POSTING_QA=YES`, all existing Agent 4 proof flags, and opt-in `AGENT4_PHARMACY_CLAIM_TRANSFER_QA=YES`, `AGENT4_PHARMACY_CLAIM_SUPPLIER_QA=YES`, `AGENT4_PHARMACY_CLAIM_SUPPLIER_RACE_QA=YES`, `AGENT4_PHARMACY_DEST_CLAIM_QA=YES`: **27/27 PASS** authenticated Fastify + PostgreSQL 18. Exact original lot 5 physical/1 reserved: return 5 denied 409 with no supplier-credit or stock mutation, return 4 committed once, duplicate replay 200 with same return ID, extra 1 denied 409, original reserved 1 handed over with original SALE/COGS evidence. Separate simultaneous supplier return 4 and handover 1 both committed with one original SALE + one original SUPPLIER_RETURN COGS movement, remaining lot 0, no claims. Destination original reservation survived separate cross-branch whole-lot dispatch/receipt unchanged; total global stock conserved.
- Original whole-lot transfer, disposal, loss, quarantine, supplier/damaged/moved-lot return suite: **17/17 PASS** on the changed route with a separate authenticated shop fixture and same disposable DB.
- `npm run test:pharmacy:source`: **49/49 PASS**.
- `npm run typecheck`: **PASS**.
- `npm run build`: **PASS** React/Vite and esbuild Fastify API; existing Zod comment and large chunk warnings, no build failure.
- `npm run test:e2e:pharmacy-relocation`: **1/1 PASS** Chromium (mock/fixture UI, not a complete authenticated checkout/return+PG browser journey).
- `git diff --check`: PASS before commit. Existing print/browser evidence from `77820188` and `b2b39551` is reused only for unchanged source.
- A failing pre-patch HTTP 500 negative was reproduced with stock rollback; after patch identical scenario returns HTTP 409. No production schema, backup, R2, operator or device was touched.

## Exact integration requirements and holds

1. Preserve registered 87 historical migrations/checksums. A00 controls post-110 forward-only numbering/admission of five Agent 4 candidates and any concurrent Agent 1/3 proposals; do not silently activate SQL or advanced flags.
2. This task branch includes only its own original-source patch and QA. Review latest `task/agent3-cash-correction-hardening-20261124` independently (A00 comparison is divergent, 18 ahead/9 behind at this review) before certifying CASH refund/shift/drawer variants. The existing Agent 4 paid customer return proof remains **MANUAL_BANK only**. Do not apply Agent 3 patches directly within Pharmacy.
3. Independent cross-module acceptance must still prove actual full authenticated React/Chromium → Fastify → PG18 checkout/reservation/handover/customer return at the latest combined/frozen A00 SHA, not a fixture UI test plus isolated API test.
4. Simultaneous loss/disposal/recall/held-lot relocation with live original batch claims and branch revocation/replay on an exact combined schema require dedicated independent cases. Existing no-claim 17/17 and reserved source/destination proofs do not certify every overlap.
5. Actual pharmacy regulatory classification/operator authorization, physical batch inspection and supplier handoff witness; real Android scanner/printer receipt/return remain external explicit release holds.
6. Real installation-specific migration lineage/rollback, privileged function ownership, FORCE RLS, current backup+media receipt and independent recovery evidence must be reviewed by A00 before any release.

**No independent A00/main merge, production SQL admission, live feature activation, production deployment or device certification.**
