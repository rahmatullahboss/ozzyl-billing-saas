# Agent D — original stock lifecycle: reconciliation slice (2026-11-21)

Base (refreshed combined candidate): `1a2ee720753e27a2ef364765137f3af497cf0674`.
Task branch: `task/agent-d-g16-stock-reconciliation-20261121`.
Scope / file ownership: new product-scoped read-only service, G16 route registration and owner workspace integration, targeted synthetic QA. A00 owns combined admission. No generic DML grant, new inventory authority, migration, production activation or financial mutation.

## Source reconciliation

- Combined baseline already contains original branch count + approval `636ef332`, original ordinary PCS supplier return `33843b24`, and the previously integrated original clean opening, GRN, transfer, reserve/handover. Do not recreate.
- Owner-only authenticated GET `/api/shops/:shopId/inventory-reconciliation/:productId` under scoped REPEATABLE READ. Compare canonical global physical/reserved, sum original physical stock movements, locations and location event deltas, per-location original reservation claims, original posted invoice-line claims, and forward/reverse transit. Compare transfer line dispatch/accept/quarantine/origin-return quantities and location/actor/action to linked transfer events; flag orphan transfer location events.
- Report unmatched original invoice-line/claim rows independently of aggregate totals. Exact quantities stay decimal strings/BigInt. Legacy or untracked status is never balanced/certified.
- Existing responsive G16 owner workspace offers product selection, read-only balances and issue list. No second Android implementation.
- Diagnostic only: aggregate evidence is not a witnessed count or certified historical opening. Does not prove every event's chronology or every source movement's identity, delegated serial/batch/pack identity, or individual loss origin. No guessed historical locations or automatic corrections.

## Focused local QA

- Isolated docker PostgreSQL 18 at loopback 55973, fresh g16qa, 87 existing migrations and original G16 location candidate; `AGENT_D_DISPOSABLE_QA=YES G16_QA_PORT=55973 node --import tsx scripts/agent-d-stock-reconciliation-http-qa.ts`: **3/3 groups PASS**. Authenticated original HTTP: positive conservation including reverse transit, owner/cashier and cross-tenant denial, legacy not certified, intentional original movement/reservation/transfer/location drift detected, repeat reads, no new generic location DML.
- `node scripts/g16-chromium-ui-qa.mjs`: **7/7 PASS**. Mock API Chromium desktop and 390px shared React/Capacitor-sized UI, owner report, no mutation, cashier hidden, no overflow. Not native device certification.
- Existing mutation writers / migrations unchanged, so full historic QA and backup/restore are not repeated. Full cross-agent exact combined runtime/Android/production certification remains A00 work.
- `npm run typecheck`, `git diff --check` required before commit.

## Remaining work / HOLD

Historical opening with existing reservations is still fail-closed: original verified lineage must be reconciled without re-posting historical location movements; missing authority must not be fabricated. Cycle counts can perform approved local/global adjustments on combined baseline, but Agent D did not certify all owner adjustment variants. Quarantine/damage/expiry/inspected release, original SALE-linked customer full/partial return, special custody supplier returns, reservation expiry and release, multi-location allocation, cross-branch fulfillment, exact per-event loss/return and delegated serial/batch/pack reconciliation still require integrated original writer evidence. Coordinate A/B/C contracts. No full acceptance-chain PASS and no production deployment.
