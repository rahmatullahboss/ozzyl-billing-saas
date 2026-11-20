# SERIAL-P0 Agent A — sealed GRN and pack operations — 2026-11-20

Base: 9edbdd88fce13ac362f61c4bb40442ac2ecdcc10 (A00 authenticated loose-GRN acceptance).
Branch: task/agent-a-sealed-serial-pack-20261120. Candidate only; RELEASE HOLD, no deployment, main merge, live migration or flag activation.

## Implementation and dependency handoff
- Preserve the original loose GRN restricted writer; the sealed writer independently checks authenticated OWNER, session, branch/location/epoch, original receipt and original physical/location GRN movement in the current transaction, exact original serial membership, lot/expiry, configured BOX/CARTON factors where present.
- Install only in disposable QA after the G16 runtime, tracked-order and A00 combined prerequisite candidates have been installed. Apply original loose GRN candidate first, then serial_p0_original_sealed_grn_UNNUMBERED.sql, then serial_p0_pack_operations_UNNUMBERED.sql. Agent E/A00 own final global order, numbering, installation-history reconciliation and migration admission. Do not register these files in manifest without approval.
- sealed candidate SHA256: 8b4235e00bb3c6ee5b8e58a6fce62d076fa3d32ccd6e97ebbf2472580335361a
- operations candidate SHA256: 4fd2d59f16138de733657f7e4a64555b1334900649edfe84ecdea48f41429051
- electronics_pack_post_original_sealed_grn(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb) returns event UUID. Only original in-transaction receipt evidence can authorize it.
- electronics_pack_apply_operation(uuid,uuid,uuid,uuid,text,bigint,text,uuid,uuid[],text,text) returns canonical operation result. Receives selected existing unit/box IDs, not a client-authored snapshot. SQL derives before/after; existing MUS reclassification planner independently verifies the result before commit. Both routes extend original modules. UI uses original purchase and physical pack panel (shared React/Capacitor).
- App metadata remains SELECT-only; only restricted definer execution. NOLOGIN poster receives only necessary grants including immutable serial ID column UPDATE for PostgreSQL row locking, not custody state or invoice mutation. Original identity/provenance guard and FORCE RLS stay intact.

## Agent B / Agent E / A00 integration boundary
- Original electronics_serial_units and original stock/location movement rows remain canonical. Physical pack membership is exact classification, not a new physical stock ledger. Agent B must integrate true original location-changing serial custody (transfer, return and warranty) with exact original unit identity, membership and source/destination movement in one transaction. Existing immutable location guard and nonzero transfer/return/adjust/cutover fence intentionally reject unsupported transitions. Do not bypass them or fabricate location assignments.
- Existing aggregate MUS allocation conflicts fail closed pending independently reviewed reconciliation. Exact location available/reserved parity must hold. No historical membership inference.
- Agent E: review least privileges, immutable history, candidate order, all-installation ledger and checksum lineage. A00: independent review of shared route files and exact combined SHA, hardware/Android acceptance, stock/security/finance release gates. This document is a handoff, not evidence of another agent's approval.

## Actual local evidence
Task-owned disposable postgres:18 (ozzyl-agent-a-pack-qa-20261120, 127.0.0.1:55894/g16qa), synthetic data; no production connection.
- G16 runtime 36/36, tracked order 13/13 and A00 combined prerequisite DDL/RLS PASS at disposable baseline setup; 87 migration entries preserved.
- G16_QA_PORT=55894 node --import tsx scripts/serial-sealed-grn-pg18-qa.ts: 9/9 PASS on final backend source, real authenticated Fastify inject and PostgreSQL 18; original loose plus sealed mixed GRN, four operations, exact stock/serial/membership/location 7 each, 6 immutable pack events, 2 original stock movements, 2 original payables (700 minor units) and 2 receipts. Wrong capacity, absent map, partial or duplicate membership, stale epoch, inactive branch, foreign shop and actual foreign serial, wrong lot/GRN, wrong source, revoked session, mismatch replay, concurrent same-key replay and forced outer rollback tested. App DML and helper function grants remain denied; NOLOGIN and FORCE RLS verified.
- Focused serial/MUS: 34/34 PASS after planner update.
- Playwright serial-pack.config.ts: 2/2 PASS; actual shared UI rendered desktop and 390px mobile, mock HTTP (real HTTP separately tested above). Initial mobile test locator timeout corrected to use accessible combobox role.
- npm run build: PASS (TypeScript, Vite, esbuild API bundle; nonblocking existing-style chunk/dependency warnings).
- Physical Android/device or scanner UAT not executed, all-installation migration lineage and combined finalized release QA not certified. No production activation.
