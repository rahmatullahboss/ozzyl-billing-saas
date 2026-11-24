# Agent 4 — A00 b740 reconciliation and exact claimed-lot movement protection

Status: QA_ONLY / NOT_ADMITTED / final acceptance pending.
Repository: rahmatullahboss/ozzyl-billing-saas
Task: task/agent4-canonical-pharmacy-20261123-gpt6
Original tested Agent 4 tip: 778201889298eac6c58cf40f5ebf15f8fb507896
Latest fetched main: 24c48d494febcead61702c797c086e1fa6accb2c
A00: b740d555d9bb59590420d12a2344160416065fb3
Clean task-only merge: accfaf2aecccf0df0d4cb67cea3a11839de467d7

## Source-first result
A00's nine post-4bc3a5cf commits (29 files, finance report / EMI / scanner and docs) merged into the task branch without conflicts. Existing original 87 registered migration entries and 110-candidate A00 manifest are unchanged. Do not restore the superseded old pharmacy_g16_lot_locations or pharmacy_g16_transfer_evidence schemas.

New test exposed a real issue: the authenticated whole-lot dispatch returned 200 DISPATCHED when the exact lot carried an active claim but other free stock covered the total. No competing stock engine is necessary. The first deferred-verifier-only fix rolled back but surfaced HTTP 500. The final QA-only claims proposal extends the existing conservation verifier to check aggregate original batch claims against exact original location/lot, and the existing product-row-serialized transfer writer rejects claimed lots with its existing domain error before inserting transfer evidence. Added only two read-only policy columns for the pre-existing NOLOGIN verifier. No direct DML privilege granted, no new stock balance. Existing recall/expiry holds may retain claims while prohibiting handover.

## Exact patch paths
- sql/candidates/agent4_pharmacy_g16_claims_UNNUMBERED.sql
- scripts/agent4-pharmacy-reservation-compat-pg18-qa.mjs (disposable restricted g16_writer role bootstrap, matching existing A00 runner)
- scripts/a00-g16-pharmacy-location-http-qa.ts (opt-in AGENT4_PHARMACY_CLAIM_TRANSFER_QA)
- This evidence handoff.

Candidate sequence after the exact A00 110 manifest: claims (revised), handover, partial_release, customer_return, owner_expiry. These five candidates remain unnumbered and NOT_ADMITTED. No historical migration checksums changed. A00 owns numbered admission and final combined successor order with Agents 1/3.

## Fresh real local QA results
Disposable PostgreSQL 18 only, loopback port 55866, database g16qa:
- Fresh original 87 migrated, A00 110 candidate digests checked/applied, five Agent 4 proposals applied, original ledger equal before/after, legacy probe rolled back: PASS.
- Authenticated Fastify/PG18 posting suite with existing Agent 4 flags plus AGENT4_PHARMACY_CLAIM_TRANSFER_QA=YES: 23/23 PASS after the final SQL fix. All previous 22 preserved; new test checks claimed-batch dispatch HTTP 409 and unchanged physical/claim facts.
- Existing whole-lot transfer, quarantine, supplier return, damaged supplier return, disposal, loss and moved-lot supplier-return regression suite on the same schema with independent shop fixture: 17/17 PASS after fix.
- npm run typecheck: PASS after fix.
- npm run test:pharmacy:source: 49/49 PASS at clean A00-derived merge before the final SQL-only change; not an independent final acceptance.
- npm run test:e2e:pharmacy-relocation: 1/1 PASS after fix. This is scoped Chromium UI evidence, not full authenticated Fastify+PG+Chromium checkout/return acceptance.
- Prior 77820188 print evidence is retained, not represented as a fresh run.
- No production SQL executed; no main/A00 merge or deployment.

## Remaining P0 / external holds
- Destination-side active claims during successful unrelated transfer; concurrent source dispatch vs reservation/handover, supplier-return vs reservation/handover, loss/disposal vs live claims; explicit release/recall race and exact post-transaction evidence.
- CASH and other manual refund method variants on exact Agent 3 original writer successor; current suite proves MANUAL_BANK and COGS only. No new cash authority or invented shift evidence.
- Complete real authenticated Fastify+PG18+Chromium checkout, reservation, handover and return workflow at latest combined SHA. Independent Agent 5 and A00 review.
- Installation-specific migration numbering, least-privilege acceptance, licensed operator/regulatory verification and physical receipt, Android/scanner/printer merchant device acceptance remain external release holds.
- Do not treat scoped real tests as V1 release certification.

Reproduction: use a new disposable postgres:18 database on 127.0.0.1:55866, run the existing agent4 compatibility script with AGENT4_PHARMACY_DISPOSABLE_QA=YES AGENT4_PHARMACY_POSTING_QA=YES G16_QA_PORT=55866. Then run the commands in AGENT4-CANONICAL-POSTING-IMPLEMENTATION-HANDOFF-20261124.md with AGENT4_PHARMACY_CLAIM_TRANSFER_QA=YES and the same port. Separate transfer/disposal suite flags: A00_COMBINED_DISPOSABLE_QA=YES A00_PHARMACY_WHOLE_LOT_TRANSFER_QA=YES A00_PHARMACY_WHOLE_LOT_QUARANTINE_QA=YES AGENT_C_PHARMACY_LOSS_QA=YES AGENT_C_PHARMACY_DISPOSAL_QA=YES AGENT_C_PHARMACY_SUPPLIER_RETURN_QA=YES AGENT_C_PHARMACY_DAMAGED_SUPPLIER_QA=YES. All are local disposable QA flags only.
