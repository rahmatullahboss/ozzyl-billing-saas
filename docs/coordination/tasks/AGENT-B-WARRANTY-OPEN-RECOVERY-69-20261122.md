# Agent B — authenticated opening receipt recovery, 22 Nov 2026

Reconciled A00 `1c6405fde30715fdc7752ca84b900695e7c54e05` (canonical 68 QA-only candidates) and Agent C `d6b396e9` settlement receipt evidence onto prior Agent B `92961d38` without conflicts. Candidate ordering: A00 exact 68 + same previous Agent B receipt SQL (hash 7a789e95725e9a55a1ee94fb630ffef56810875d4b7c1bc4c45d2c3a992eb624) now proposed #69. Historical 68 proposal remains unchanged. A00 manifest and original 87 registered migration entries unchanged.

## Delivery

Authenticated GET /api/shops/:shopId/warranty/claim-opening-receipt using the idempotency-key header; original OPEN event, exact shop, original creator/actor and serial ID required; cache JSON alone never qualifies. Private no-store response; missing proof returns committed:false and cannot mutate inventory or claims. Shared Web/Capacitor WarrantyManagement handles both direct serial and coverage claim opening through one request pointer per shop. Only opaque random key persisted; not complaint, serial number, customer or full payload. After reload, no POST replay; conflicting new requests blocked pending GET verification or explicit local discard after review. When server provides verified receipt, clear matching pointer and reload claim history. Generic nonserial/legacy opening without immutable evidence can be reviewed manually; no invented evidence. Real hardware not asserted.

## Executed QA

Private PostgreSQL 18 on 127.0.0.1:55955, synthetic only.
- env G16_QA_PORT=55955 A00_COMBINED_DISPOSABLE_QA=YES node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts: 68/68 canonical candidates; 87 registered unchanged. Appended unchanged Agent B SQL using container psql transaction: PASS.
- env G16_QA_PORT=55955 node --import tsx scripts/agent-b-g16-exact-return-pg18-qa.ts: 18/18 real authenticated Fastify/PG groups; read opening receipt exact claim and unit ID; no-store; forged cache cannot qualify; cashier and foreign tenant denied. Serial transfer, partial return, inspection and warranty lifecycle verified.
- node scripts/agent-b-warranty-opening-browser-qa.mjs: 2 scenarios PASS, 390px Chrome actual shared components with mocked HTTP, direct and coverage opening lost response, reload, different request blocked, GET-only recovery, opaque pointer.
- node scripts/agent-b-warranty-recovery-browser-qa.mjs: prior repair recovery regression PASS, actual component mocked HTTP.
- npm run typecheck: PASS.
- node --import tsx --test tests/agent06-exchange-atomic-workflow.test.ts tests/agent06-exchange-financial-classification.test.ts tests/agent06-exchange-partial-settlement.test.ts tests/agent06-exchange-preflight.test.ts tests/g10-web-android-client.test.ts: 40/40 PASS. Agent C's legacy canonical settlement PG evidence is carried forward, not freshly rerun or represented as ACTIVE exchange success.
- Max supported connector timeout 120s; commands below limit.

## HOLD / A00

Actual ACTIVE exchange/warranty replacement still blocked by original authority: Agent C's latest handoff explicitly retains G10_ACTIVE_LOCATION_WRITER_PENDING. Original 102/103 governance, dedicated executor principal mismatch and original return/checkout transaction composition unresolved. Do not broaden grants or fake serial/stock/financial events. Separate replacement warranty policy, exact old/new serial posting and concurrent exchange rollback remain open; real native scanner/hardware, F independent catalog and release admission pending. This branch submits tested warranty recovery; it is not full SERIAL-P0 release. No production/main mutation or deployment.
