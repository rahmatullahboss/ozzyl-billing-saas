# Agent 5 — Independent QA v0.6: reconcile evolving A00 HEAD, Finance and FORCE RLS

**Date:** 2026-11-24 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Independently verified current A00 HEAD:** `887ef83e253f250caf6b1303a62862efb15a5cca`, `integration/a00-final-complete-20261122`.  
**Disposition:** **INTERIM NO-GO / NO FINAL RELEASE CERTIFICATE**.

## Provenance correction (important)

The previous v0.5 report summarized focused tests while A00 was concurrently advancing from `0097c37c...` through `d3ec6a3...` and `887ef83e...`. Tests that began on a confirmed `0097c37c...` checkout (Pharmacy 32/32 and 19/19, 53/53 G10/EMI, 110+9 PG18, Chromium suites) are valid independently observed *scoped* QA, but **v0.5 must not be interpreted as immutable same-SHA coverage for every test**, especially the updated Agent3 physical CASH refund script. Later A00 has test/documentation deltas rather than new original runtime writer code; still, test code must be SHA-attributed correctly.

Agent 5 therefore re-verified `git rev-parse HEAD` after testing and independently re-executed the new Finance/RLS delta on clean A00 `887ef83e...`. The previous v0.5 remains audit history, **not** a final certificate; this v0.6 is the correction/addendum. No Agent 5 test changes, edits to another Agent's worktree, main merge, live SQL or deployment.

## Actual new independent tests at A00 887ef83e

One new dedicated disposable `postgres:18-alpine` database `127.0.0.1:55866/g16qa`, container `ozzyl-agent5-r6-55866` (`--rm`). The container was **stopped and removed** when tests completed.

| Exact test/command | Agent5 independent result | Evidence limit |
| --- | --- | --- |
| `env A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55866 node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts` | **110/110 SHA-pinned QA candidates PASS, 87 unchanged original registered ledger, exit 0** | Synthetic PostgreSQL 18 only, no admission. |
| `env AGENT3_MIXED_DISPOSABLE_QA=YES G16_QA_PORT=55866 node --import tsx scripts/agent3-mixed-refund-nine-overlay-qa.ts` | **9/9 A00 QA-only successor SQL PASS**, canonical `g16_post_original_manual_drawer` app EXECUTE allowed, redundant `g16_adjust_original_cash_drawer` app EXECUTE denied, ledger remains 87. | Forward-number/roles across installations NOT_ADMITTED. |
| Agent 5 custom independent `pg_class` metadata and `SET LOCAL ROLE` SQL probes on A00 110+9 | **PASS, scoped**: `pharmacy_g16_reservation_evidence` RLS **ON**, FORCE RLS **ON**; `pharmacy_g16_batch_claims` view security_invoker; `INSERT DEFAULT VALUES` denied with SQLSTATE **42501** for `ozzyl_app`, `ozzyl_g16_bill_poster` and `ozzyl_g16_correction_writer` (**3/3 negative SQL probes**). | No malicious *fully valid* forged row was tested; bill poster has deliberately authorized original source write route. |
| `env AGENT3_IMMEDIATE_DISPOSABLE_QA=YES G16_QA_PORT=55866 node --import tsx scripts/agent3-immediate-cash-method-pg18-qa.ts` | **PASS, exit 0, 5 source checkpoints**. Original authenticated Fastify mixed CASH 40/MANUAL_BANK 60 sale, original recorded full refund with 40/60 source attribution, then owner-confirmed original CASH 100 payout through original drawer/shift. Duplicate/foreign/cashier/partial denial, same-key replay, no bank-provider settlement fiction. | Synthetic signed owner-attested API/DB event, not real merchant/customer physical cash handover. |
| `node --import tsx --test tests/cash-shift-reconciliation.test.ts tests/g16-immediate-refund-allocation-evidence.test.ts tests/g16-supplier-settlement-evidence.test.ts tests/supplier-paid-return-money.test.ts tests/g16-recorded-operating-result.test.ts` | **27/27 PASS, exit 0, 0 skipped/failed**. | Focused source/unit finance and original return/COGS, not full POS browser. |
| First broader independent 3-table FORCE-RLS assertion | **FAILED, expected 3 relations but found 1**, because the **two G10 relations are absent** from actual A00 110+9 QA-only combined schema. | Genuine schema-scope gap, not an observed RLS bypass. See below. |

### R6 critical scope distinction — missing G10 relations in A00's actual schema

The **actual A00 110+9 schema** has `pharmacy_g16_reservation_evidence`, but **does not yet contain** `g10_exchange_allocations` or `g10_exchange_cash_refund_links`. Therefore Agent6's R6 **13-overlay synthetic schema** (which includes *outside-A00, unmerged* G10/Agent2 proposals) may verify RLS of those two G10 relations *only in that hypothetical overlay*. It **does not certify their presence or runtime permission in A00's current integrated schema**. Agent5 first attempted a full 3-table FORCE-RLS query and it **failed the count assertion 1≠3**. No attempt to hide, create substitute tables, loosen privileges, or admit external G10 source was made.

Agent5 then correctly narrowed its test to existing original **Pharmacy** relation: FORCE RLS/VIEW INVOKER and all three default-row SQL denials **PASS**. The stronger adversarial check—authorized tenant context plus valid forged original-event fields—remains unproven. Do not assume no INSERT privilege from a failed default row; the restricted bill-poster original trigger intentionally has INSERT permission.

## Existing prior independent evidence (not rerun as if latest 887)

- A00 `0097c37c...` checkout: Pharmacy original authenticated Fastify/PG18 **32/32** including three simultaneous reservation-first races and one ordered dispatch-first control; separate whole-lot/return/origin-recovery **19/19**. Source-only `GET 200` vs no-grant `403` now correctly assessed. Prior 110+9 and original 87 parity independently observed.
- Earlier A00 G10/EMI/warranty-advisory focused **53/53 PASS**; Chromium EMI **6/6**, origin-recovery **3/3**, Pharmacy relocation **1/1**, retail custody **4/4**, warranty responsive read-only preview **PASS**. Pharmacy thermal/print Chromium **28/28 POS58/80** and **16/16 A4/A5**, digital PDF BN/EN PASS; rendering only (`device:false`).
- Prior local Android release preflight failed for missing generated Capacitor asset; it was **not** rerun against a prepared signed Android package. Prior single-invocation optional Pharmacy fixture collision (duplicate branch membership) not repaired; suites are isolated.

## Current blockers / release decision

**P0 ACTIVE exchange still not certified:** Exact G16 approved warranty old serial return+replacement issue and restricted original G10 money/internal credit/refund and signed EMI, stock/COGS and actual invoice/payment receipts must commit in **one authenticated PostgreSQL 18 atomic transaction** with tenant/RLS, genuine positive POST, replay, concurrency and rollback. Existing original G16 preflight still explicitly `postingAllowed:false`. Unit, UI read-only, DDL overlays and an isolated event-`xmin` test do not substitute for actual combined positive posting.

**Migrations still NOT_ADMITTED:** 87 historical registered, pinned 110 and nine unnumbered A00 successors QA-only. Any separately tested four outside-A00 G10/Agent2 proposals and derivative versions are **not integrated**. All-installation installed-ledger identity/alternative historical lineages, forward-only numbering, restricted grants and physical restoration require A00/migration approval.

**External/full QA:** Complete authenticated actual POS→G16→Finance→Pharmacy flow and all role/tenant positives/negatives on one frozen source; regulated operator physical inspection; merchant/provider payout; signed Android camera, USB/Bluetooth printing and auto-cut; verified joined DB+private-media backup/restore and actual rollback remain unverified. No true final source freeze was declared.

**Final Agent5 release decision: INTERIM NO-GO.** A00 owns integration/migrations/deployment; do not admit unnumbered SQL, enable ACTIVE POST, merge incomplete work into main or issue a final GO. Preserve actual PASS and FAIL evidence; rerun final full matrix only after A00 freezes a source and approved dependency graph.