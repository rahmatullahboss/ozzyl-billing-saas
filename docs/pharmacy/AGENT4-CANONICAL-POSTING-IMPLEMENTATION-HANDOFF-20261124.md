# Agent 4 — Original G16 Pharmacy posting: implementation, PG18 evidence and A00 handoff

**Reviewed:** 2026-11-24 (Asia/Dhaka). **Repository:** `rahmatullahboss/ozzyl-billing-saas`.
**Task branch:** `task/agent4-canonical-pharmacy-20261123-gpt6`. **Source basis:** `integration/a00-final-complete-20261122` @ `4bc3a5cfc1c6bab08db1870962e630827858719f`.
**Current remote main at source review:** `24c48d494febcead61702c797c086e1fa6accb2c`.
**Earlier lineage:** `task/final-agent-e-pharmacy-batch-20261122` (`c426fbc1` reservation precursor; `e1b05644` return precursor), `task/agent4-pharmacy-canonical-posting-20261123`.
**Status:** **QA IMPLEMENTED, NOT ADMITTED, P0 RELEASE HOLD**. Only A00 may admit migrations and merge to canonical integration, `main`, or production. No synthetic regulatory approval is valid outside disposable QA.

The preceding audit `AGENT4-SOURCE-FIRST-G16-RECONCILIATION-20261123.md` found the old proposals incompatible: `pharmacy_g16_lot_locations` and `pharmacy_g16_transfer_evidence` no longer exist after the current A00 110 candidates. **Neither old SQL file was merged or cherry-picked.**

## 1. Reuse map and exact verified delta

The following **already existing original stock and finance authorities** were reused, not cloned:

| Existing source | Reuse |
|---|---|
| `src/branch/g16-tracked-order.ts`, `sql/candidates/g16_tracked_order_UNNUMBERED.sql` | Original tracked invoice/line, original stock location, RESERVE/HANDOVER/RELEASE and locking |
| `sql/candidates/a00_g16_pharmacy_origin_location_fefo_UNNUMBERED.sql` | Original `g16_pharmacy_lot_location` and GRN-derived lot location authority |
| `sql/092`–`094`, `pharmacy092_apply_canonical_movement()`, `pharmacy094_original_lot_return()`, `pharmacy_batch_events` | Canonical physical sale/return and immutable batch genealogy |
| `src/order-partial-return-repository.ts`, `g16_apply_original_partial_return()` | Same original partial credit, refund and physical stock writer |
| `cogs_record_stock_movement()`, original refund allocation and `refund_records` | Same original COGS/Finance authority, no second journal |
| `g16_expire_original_authorized_order()`, `g16_due_auto_expiry_orders()`, `src/branch/g16-expiry-worker.ts` | Existing owner-authorized expiry, worker scope, audit and retry |
| `src/pharmacy/batch-routes.ts`, `web/retail/PartialReturnDialog.tsx`, `src/pharmacy/invoice-batch-history.ts` | Existing authenticated owner batch-source discovery, shared Web/Capacitor UI and historical receipt |
| Existing GRN, lot hold/quarantine, recalled-lot guards, relocation, whole-lot transfer, supplier return, disposal, manual contact audit | Not replaced, bypassed, or directly altered by the legacy candidate |

**Five forward-only, unnumbered, NOT_ADMITTED SQL proposals** (in strict order):

1. `sql/candidates/agent4_pharmacy_g16_claims_UNNUMBERED.sql` — immutable original reservation batch-claim evidence, RLS, FEFO lot attribution, original location/line/product conservation; no independent physical stock ledger.
2. `sql/candidates/agent4_pharmacy_g16_handover_UNNUMBERED.sql` — fail-closed source-anchored changes to original tracked order, FEFO movement, original lot-location historical view; partial and final HANDOVER from exact reserved original lots.
3. `sql/candidates/agent4_pharmacy_g16_partial_release_UNNUMBERED.sql` — original unhanded partial customer-return releases exact batch claim; existing original return credit/stock transaction remains authoritative.
4. `sql/candidates/agent4_pharmacy_g16_customer_return_UNNUMBERED.sql` — exact original SALE movement + batch-sale-event foreign-key source on **existing** `stock_movements`, same physical RETURN writer, owner-verified inspection/QUARANTINE, original COGS proof, same lot-location history and existing owner lot hold. An original lot carrying another live claim fails closed on ordinary quarantine. No returned unit becomes saleable automatically.
5. `sql/candidates/agent4_pharmacy_g16_owner_expiry_UNNUMBERED.sql` — adapts only the original owner-delegated expiry eligibility and existing restricted worker RELEASE to real batch claims; never changes physical quantity directly.

**Minimal source changes, no duplicate route/screens:** `src/order-partial-return-repository.ts` gates exact original pharmacy source ids at the existing return writer; `src/pharmacy/batch-routes.ts` reports exact-batch readiness only if both original schema + guarded return writer are installed. Existing `PartialReturnDialog.tsx` and Web/Android source remain shared and unchanged.

**Executable QA:** `scripts/agent4-pharmacy-reservation-compat-pg18-qa.mjs` and extended `scripts/a00-g16-pharmacy-location-http-qa.ts` run only on disposable `g16qa` PostgreSQL 18, with an explicit QA flag and no external DB environment; test-only expiry time travel uses an administrator inside synthetic disposable DB and restores original trigger.

## 2. Mandatory requirement matrix (source implementation vs final admission)

A00 classification language is used verbatim. `IMPLEMENTED_BUT_QA_PENDING` means task-branch implementation with PG18-focused evidence, **not** A00-installed/live.

| # | Requirement | Classification | Source/evidence and remaining gap |
|---|---|---|---|
| 1 | Original master/batch/GRN/manufacturer/expiry | ALREADY_IMPLEMENTED_AND_INTEGRATED | Existing GRN, `src/pharmacy/batch-routes.ts`; original QA 1–3 |
| 2 | Exact batch FEFO reservation | IMPLEMENTED_BUT_QA_PENDING | Candidate 1 + current original lot view; QA 8 |
| 3 | Atomic G16 reservation posting | IMPLEMENTED_BUT_QA_PENDING | Candidate 1 + `g16_apply_original_tracked_order_line`; original product/location locks; QA 8, 21 |
| 4 | Double reserve/oversell/concurrency | IMPLEMENTED_BUT_QA_PENDING | Original locks + batch evidence + conservation; QA 8, 21 |
| 5 | Tablet, Strip, Box, Carton factors | IMPLEMENTED_BUT_QA_PENDING | Original `selling_factor`/snapshot, batch atomic unit rule; QA 16–18, Tablet=PCS |
| 6 | Exact partial/final handover | IMPLEMENTED_BUT_QA_PENDING | Candidate 2 + original `pharmacy092_apply_canonical_movement`; QA 9 |
| 7 | Cancellation/release and auto-expiry | IMPLEMENTED_BUT_QA_PENDING | Candidates 3/5 + existing restricted expiry worker; QA 13, 19–20, 22 |
| 8 | Immutable location/batch/invoice/handover | IMPLEMENTED_BUT_QA_PENDING | Original movement/history + batch evidence; QA 9–12 |
| 9 | Customer partial/full medicine return | IMPLEMENTED_BUT_QA_PENDING | Candidates 3/4 + original partial-return writer and Fastify; QA 10–12, 22 |
| 10 | Original sold batch, handed qty, return caps | IMPLEMENTED_BUT_QA_PENDING | Exact source FK + original SALE event proof, original line history and quantity cap; QA 10/11 |
| 11 | Authorized refund and COGS reversal | IMPLEMENTED_BUT_QA_PENDING | Original refund allocation/COGS only; paid MANUAL_BANK API and cost parity QA 12. Separate CASH shift/device and complete refund variants still need full release QA |
| 12 | Inspected restock vs quarantine | IMPLEMENTED_BUT_QA_PENDING | Return enters original QUARANTINE, no automatic saleable release; QA 10 |
| 13 | Expired/recalled/held/quarantined denial | IMPLEMENTED_BUT_QA_PENDING | Original safety and lot hold; QA 5,14,15 plus source policy tests |
| 14 | Automatic expiry, no direct stock mutation | IMPLEMENTED_BUT_QA_PENDING | Original owner-delegated restricted worker, no direct stock grants; QA 19–20 |
| 15 | Owner inspection, release, disposition | EXTERNAL_ACCEPTANCE_BLOCKED | Existing owner custody actions; genuine physical inspection, licensed operator authorization and controlled release cannot be invented |
| 16 | Recall invoice/customer-contact history | ALREADY_IMPLEMENTED_AND_INTEGRATED | Original recall and manual contact receipts; QA source audit |
| 17 | Never fabricate notification delivery | ALREADY_IMPLEMENTED_AND_INTEGRATED | Manual contact receipt is **not** message delivery evidence |
| 18 | Cross-branch lot transfer and supplier return | IMPLEMENTED_BUT_QA_PENDING | Prior A00 whole-lot transfer and original supplier-return logic reused; independent new claim vs relocation/transfer cost and concurrency at integrated SHA outstanding |
| 19 | Damage/expiry/recall disposal | IMPLEMENTED_BUT_QA_PENDING | Existing owner/stock/COGS disposal path; physical witnesses and fully integrated negative tests outstanding |
| 20 | Receipts, historical/digital batch invoice | IMPLEMENTED_BUT_QA_PENDING | Original invoice-batch query + existing receipt render; thermal Chromium 28 groups, page Chromium 16, digital PDF BN/EN; actual deployed Android printing not verified |
| 21 | Shared Web and Capacitor Android | IMPLEMENTED_BUT_QA_PENDING | Existing single shared React UI/return modal; TS/build and Chromium print/relocation green; actual device and logged-in full return-dialog interaction unverified |

**Old physical transfer/lot-location names:** `SUPERSEDED_BY_NEWER_IMPLEMENTATION`. No old movement trigger remerged.
**Regulator/operator physical approval and actual message delivery:** `EXTERNAL_ACCEPTANCE_BLOCKED`.

## 3. Evidence (all synthetic disposable PG18, no production)

- **Schema baseline:** 87/87 existing numbered migrations + exact ordered 110/110 A00 manifest SHA256 checks. Five new candidates load transactionally after those, while no original migration ledger entry is altered. Old incompatible SQL can only be briefly probed in a savepoint and rolled back.
- **Original stock + authenticated Fastify:** `scripts/a00-g16-pharmacy-location-http-qa.ts` with the independent `AGENT4_PHARMACY_*_QA=YES` flags: **22/22 PASS**, including exact original batch FEFO 3+2, duplicate/oversell, partial/final handover, examined batch return with physically quarantined 1+2, paid original MANUAL_BANK refund + COGS parity, wrong batch and original receiving branch denial, idempotent replay, tenant/RLS, concurrent competing reservations, recall after reserve, other-lot hold, PCS/STRIP/BOX/CARTON, owner delegation, real restricted expiry worker and partial unhanded release.
- **Independent regressions:** `npm run typecheck`: PASS. `npm run build`: PASS (Vite + API/esbuild; existing chunk-size warnings). `npm run test:pharmacy:source`: **49/49 PASS**. `npm run test:e2e:pharmacy-print`: **thermal 28**, **page 16** Chromium groups + **BN/EN digital PDF** PASS, no real device. `npm run test:e2e:pharmacy-relocation`: **1/1 Chromium PASS**.
- **Transaction negative acceptance:** G16 wrong shelf/branch, foreign-tenant read denied, oversell vs another claim, race one winner, repeated handover after delivered, wrong original batch, exceeding original qty, recalled lot handover rollback, no physical change on release, role restriction, exact refund replay and cost equality tested at source-candidate SHA.
- **Not certified:** Production schema admission, staging/live fully authenticated Web/Android device checkout/return, all legacy/numerous POS regression suites, all external physical receipt/release approvals, complete supplier-return/transfer vs simultaneous claim, owner CASH refund shift, and independent Agent 1/3 financial/stock certification.

## 4. A00 integration protocol and release holds

1. A00 must fetch current main/A00 and ALL related Agent 1 (G16 stock), Agent 3 (Finance/COGS), and Agent 4 branches; classify ancestry/equivalent commits and validate this delta against the latest moving canonical integration. No blind cherry-pick. Re-run fresh schema and **same authenticated PG18** test script after admitting the new forward-only candidates in a migration order approved by A00. Existing 87 numbered migrations and previous 110 candidate manifest must not be rewritten.
2. Independent reviewer must check new SECURITY DEFINER function bodies, RLS, restrictive grants, batch-claim/physical-stock invariants, transaction atomicity, discount/refund allocation, cost matching, outage/retry safety, and regression on original supplier returns, held-lot relocation, disposal and transfer.
3. A00 must **not merge to main or deploy** while external licensed inspections, real physical batch evidence, device QA, release permissions or any negative acceptance case remains open. No synthetic QA approval conveys legal or operator activation.
4. This task branch is **source change + QA handoff**, not release certification. Any unavailable operator evidence stays an explicit HOLD. Previously started V1 Pharmacy functionality is **not** deferred to V2.
5. Synthetic PG18 container may be removed after recording evidence; never preserve fake identity or regulator approval in production.

**Reproduction (disposable only):** bring up `postgres:18` on localhost port `55865`, blank DB `g16qa`; run `AGENT4_PHARMACY_DISPOSABLE_QA=YES AGENT4_PHARMACY_POSTING_QA=YES G16_QA_PORT=55865 node --import tsx scripts/agent4-pharmacy-reservation-compat-pg18-qa.mjs`; then run `AGENT_C_PHARMACY_LOSS_QA=YES AGENT_C_PHARMACY_DISPOSAL_QA=YES A00_COMBINED_DISPOSABLE_QA=YES AGENT4_PHARMACY_POSTING_QA=YES AGENT4_PHARMACY_RETURN_QA=YES AGENT4_PHARMACY_CONCURRENCY_QA=YES AGENT4_PHARMACY_EXPIRY_QA=YES AGENT4_PHARMACY_UNIT_QA=YES AGENT4_PHARMACY_HELD_CONCURRENT_QA=YES AGENT4_PHARMACY_RECALLED_CLAIM_QA=YES G16_QA_PORT=55865 node --import tsx scripts/a00-g16-pharmacy-location-http-qa.ts`. All scripts reject production DB variables.

**A00 handoff SHA:** see exact task-branch pushed commit associated with this document. **Release decision remains HOLD until A00 acceptance.**
