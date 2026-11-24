# Agent 5 — Independent QA continuation v0.3 (A00 5a66c2a1) — INTERIM NO-GO

**Date:** 2026-11-24 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Verified immutable integration SHA:** `5a66c2a1dd39b343bba4f447032d5cbe389fbea8`  
**Integration ref:** `integration/a00-final-complete-20261122`  
**Independent execution location:** isolated local checkout `/data/pos/ozzyl-a00-qualified-integration-20261124-gpt6`; `git rev-parse HEAD` matched the above GitHub SHA  
**Disposition:** **INTERIM NO-GO / NOT A FINAL GO–NO-GO CERTIFICATE.** A00 has not declared the final multi-agent source freeze; Agent 5 is not an integration, migration-admission or deployment authority.

## Independent real execution on the pinned tracked source

All commands below were executed by Agent 5 in this QA continuation, **not copied from another Agent's test summary**. One new, exclusive, disposable `postgres:18-alpine` container `ozzyl-agent5-acl-55896` was started on `127.0.0.1:55896/g16qa`, with no production database/environment credentials. It was stopped and removed (`--rm`) when these tests finished. Original source and other agents' worktrees, databases and containers were left unchanged.

| Test | Actual independent result | Limits |
| --- | --- | --- |
| `env A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55896 node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts` | **PASS, exit 0**. 110/110 SHA256-pinned unnumbered candidate SQL; original 87 registered migrations unchanged. | Synthetic PostgreSQL only; not forward admission. |
| Agent 5 custom read-only-code / disposable-DB overlay verification using `node --input-type=module -e` with `pg` and the original candidate files | **PASS, exit 0**. Applied **9/9** extra SQL in exact order: Agent1 one-sided custody (1), Agent3 original CASH (1), Agent4 claims/handover/partial release/customer return/owner expiry (5), Agent3 immediate retail CASH (1), A00 drawer ACL successor (1). Registered ledger stayed 87. | Only in isolated disposable DB; no production SQL. |
| Same independent overlay: `pg_proc` / `aclexplode` / effective role tests | **PASS**. Obsolete `g16_adjust_original_cash_drawer` is SECURITY DEFINER owned by `ozzyl_g16_shift_handover_writer`; `PUBLIC`, `ozzyl_app`, correction writer lack EXECUTE. Actual `SET LOCAL ROLE ozzyl_app` invocation rejected with SQLSTATE **42501**. Original `g16_post_original_manual_drawer` remains app-callable with same restricted owner. | Does not prove every other grant or live installation. |
| `env A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55896 node --import tsx scripts/a00-g16-cash-http-qa.ts` | **6/6 PASS, exit 0**. Authenticated original drawer, role/branch denial, replay, counted payout, shift close. | Original initial refund source seeded synthetically; full end-to-end source creation not certified. |
| `env AGENT3_IMMEDIATE_DISPOSABLE_QA=YES G16_QA_PORT=55896 node --import tsx scripts/agent3-immediate-cash-method-pg18-qa.ts` | **PASS, exit 0**, 4 positive checkpoint lines. Original `CASH_SALE`→Mobile, Bank→CASH, mixed-source full refund allocation, exact drawer, replay, owner/cashier/shift denial, amount-only fail-closed. | Recorded method correction and original refund allocation, not a real bank reversal or merchant cash payout. |
| Pharmacy Fastify PG18, Agent4 posting/return/claim/FEFO/recall/concurrency/expiry/unit/destination/supplier race flags | **31/31 PASS, exit 0** after isolating optional suites. Includes original paid MANUAL_BANK partial-return record/COGS, wrong-tenant and claimed-batch race denial. | No real customer/physical batch/operator witness; not the React checkout form. |
| Pharmacy Fastify PG18, separate A00 whole-lot transfer/quarantine/loss/disposal/supplier return/held and bulk-hold suite | **19/19 PASS, exit 0** with separate flags. | Synthetic physical evidence. Origin-recovery compatibility flag excluded for the reason below. |
| Android `npm run mobile:android:release:preflight` | **FAIL, exit 1**: `android/app/src/main/assets/capacitor.config.json` missing from this clean checkout. | Does not prove the asset is absent from any already-built device APK. No signed APK or device acceptance. |

### Two failed QA invocations — retained, not silently reclassified

1. Enabling *both* Agent4 claimed-lot transfer tests and A00 original whole-lot transfer tests in one invocation led to **PostgreSQL SQLSTATE 23505**, duplicate `branch_memberships_pkey` row during the second optional fixture's `INSERT` (line ~769), after **31 positive** checkpoints. This is a test-fixture composition collision observed in the combined opt-in run; whether any feature bug exists is not established by this exception. Split independent runs subsequently finished **31/31** and **19/19**. A00/test owner should make the fixture idempotent or isolate those suites without weakening business checks.

2. Enabling the optional `AGENT_D_ORIGIN_RECOVERY_QA` flag in the whole-lot suite led to **assertion FAIL, exit 1** at line ~806: the test expected ordinary cashier `GET /inventory-transfers/:id` to return **403** after revoking destination access, but received **200**. The cashier still had an **active source branch membership**. Current `g16TransferDetailTx` explicitly permits normal transfer detail with either source-side or destination-side grant (lines ~585–602), so the 200 may conform to present permission semantics rather than establish a leak. **Do not certify origin-recovery negative authorization until policy and assertion are independently reconciled.** That optional test was excluded from the subsequent **19/19** run; no source or test expectation was altered.

## Prior v0.2 / earlier 07b01e evidence (not recounted as new 5a66 execution)

Previous Agent5 independently executed `33/33` focused unit tests, `49/49` Pharmacy source tests, `6/6` Chromium EMI tests, `npm run typecheck` and original BANK/MOBILE correction PG18 under tracked A00 `07b01e16`. Since `07b01e16` to `5a66c2a1` the only new executable source change relevant to this independent slice is the unnumbered ACL SQL successor; risk-based QA reverified all 110+9 SQL and the affected canonical CASH and Pharmacy graph. Prior results are *historical reusable scoped evidence*, **not** new final frozen-SHA execution.

## Independent acceptance / release gate

| Area | Status |
| --- | --- |
| 110 + 9 synthetic DDL ordering / original migration ledger | **PASS — scoped QA only; NOT_ADMITTED** |
| Obsolete drawer SECURITY DEFINER ACL and app-role denial | **PASS — scoped QA only** |
| Canonical CASH HTTP + immediate recorded-method/partial finance | **PASS — scoped QA only** |
| Pharmacy original FEFO / claim / handover / customer return / paid MANUAL_BANK history / supplier races | **PASS — scoped PG18, 31+19 separate suites** |
| Origin-recovery cashier authorization regression | **BLOCKED — assertion/source policy discrepancy** |
| Actual **ACTIVE G16 old/new serial replacement + equal/upgrade/downgrade signed original finance, cash/internal credit, EMI in one atomic transaction** | **P0 BLOCKED — no final source-specific complete POST certification** |
| Whole POS Web/Chromium actual original checkout→handover→refund, combined G16 serial/COGS/Finance | **NOT CERTIFIED on final frozen source** |
| Android signed APK / real camera, Bluetooth SPP auto-cut / real printer | **BLOCKED; local release preflight failed** |
| All-installation installed-ledger read, forward-only numbering, role/RLS/rollback and source migration admission | **BLOCKED** |
| Actual scheduled DB+private-media joined receipt and applicable independent restore/rollback, merchant/operator/provider signoff | **EXTERNAL HOLD / NOT VERIFIED in this run** |

**Release decision: NO-GO.** Do not merge advanced implementation into `main`, admit unnumbered SQL, enable ACTIVE flags, deploy, or represent any previous Agent self-report as independent final evidence. A00 must freeze one final immutable SHA after completing remaining P0 work. Agent 5 must then independently run actual full POS/G16/Finance/Exchange/Pharmacy/RLS/migration/Chromium/Android tests against that final SHA and issue a **new SHA-specific final certificate**. This document is only an interim independent evidence update.
