# AGENT F — Independent incremental certification (2026-11-20)

**Verdict: RELEASE HOLD / NOT final certification.** A00 has not published an exact final combined SHA of Agents A–E. Agent F's independently tested runtime tree is the owner-supplied continuation `9edbdd88fce13ac362f61c4bb40442ac2ecdcc10`; the only local changes are this report and a new read-only executable QA script. No source implementation, candidate SQL, registered migration, live DB, flag or deployment changed.

## Source intake

- Repository: rahmatullahboss/ozzyl-billing-saas. Server isolated worktree: /data/pos/ozzyl-agent-f-independent-cert-20261120; branch task/agent-f-independent-cert-20261120.
- Successful fresh `git fetch origin` before review and again after baseline tests. Remote main: `bf792fff7ca4bcc079bc652b1770ef7f2d347340`. Latest remote A00 continuation matched supplied checkpoint; R2 `8c988db71b2b2e6ed90cd24231b83c7e1ca3bee0`, original restricted writer integration `f30a212034ede3e4809223fd1bc5c44e2527de41`. Agent A–E newer deliverables were not yet published in the fetched refs; uncommitted work in other worktrees was not touched.
- Read AGENTS.md, engineering guardrails, architecture/data tenancy, risk-based QA, shared Web/Android reuse contract, R2 HOLD, previous independent SEC-P0 report and loose GRN original HTTP evidence. Preserve all current original engines.
- Risk: independent security/stock/finance QA only; no changes to runtime code or its migration dependencies.

## Newly executed evidence, not copied from A00

Task-owned Docker postgres:18, local trust, loopback 127.0.0.1:55946/g16qa. All fixtures synthetic, with fresh canonical 87-entry schema. `npm ci --no-audit --no-fund` installed 333 packages.

Execute in order with `G16_QA_PORT=55946 node --import tsx scripts/<file>` (the SEC script also accepts node directly):

| Executed script | Observed | Scope |
| --- | --- | --- |
| g16-pg18-runtime-qa.ts | 36/36 PASS | Real PG18/Fastify, cross-shop/branch, revoked membership, immediate sale/dispatch race, conservation, branch issue/payment, restricted refund, replay |
| g16-tracked-order-pg18-qa.ts | 13/13 PASS | Native PG18 original unpaid reservation and partial/full handover, cancellation vs handover race; paid physical order still denied |
| a00-final-combined-candidates-pg18-qa.ts | PASS | Four candidate SQLs applied; ledger remained 87, no numbered candidate; FORCE RLS |
| g16-original-grn-pg18-qa.ts | 11/11 PASS | Original receipt/location stock, rollback, replay, concurrent stale stock, authentic HTTP and legacy OFF |
| serial-loose-grn-pg18-qa.ts | 8/8 PASS | Original GRN, serial membership and AP, authenticated Fastify inject; replay, wrong location, anonymous and revoked session; unsupported sealed GRN rolls back |
| sec-p0-pack-dml-pg18-qa.mjs | 3/3 negative attempts denied, ACL PASS | Direct app DML cannot forge event, container or membership |
| agent-f-independent-pg18-qa.ts | 5/5 PASS | New independent catalog assertions and exact committed GRN provenance; read-only DB transaction |

**76/76 scoped database-backed checks PASS** across counted suites, plus DDL and ACL catalog summaries. These are not the entire final release certification. `npm run typecheck` PASS. Focused Node tests 76/76 PASS (8 files: g16-branch-warehouse-contract, g16-finance-origin, g16-finance-report, g16-location-transfer-guards, g16-opening-certification, g16-stock-compatibility, serial-physical-pack-persistence, sec-p0-serial-pack-acl); these are source/unit/adapter tests, not full operational acceptance.

New script `scripts/agent-f-independent-pg18-qa.ts` checks explicit loopback QA port, denies production/existing DB environment, checks PG18 and the existing 87 ledger rows, runtime role flags, two protected NOLOGIN roles and absence of app role membership, 16 named tables FORCE RLS and no generic or column-level INSERT/UPDATE, DELETE/TRUNCATE, and 10 named SECURITY DEFINER functions for exact inventory, fixed search path and no PUBLIC EXECUTE (six restricted poster-owned; four privileged auth/branch helpers whose bodies and least privilege still need full final review). Also compares persisted loose-GRN affected-unit counts, membership, original serial, original stock event, and original location event counts. It deliberately fails if the reviewed function inventory changes; update explicitly after review, not by suppressing the check. No assertion here authorizes raw SQL users to impersonate session provenance.

## PASS / FAIL / SKIP — 20 assigned requirements

| Requirement | Status at checkpoint | Evidence or limitation |
| --- | --- | --- |
| 1 Tenant isolation and FORCE RLS | PASS scoped | PG18 negative cross-shop plus catalog checks |
| 2 Branch/location auth | PASS scoped | G16 & original GRN/track tests |
| 3 Sessions/revoked memberships | PASS scoped | Native PG18 plus authentic Fastify rejections |
| 4 Shop capability | PARTIAL / SKIP final | Explicit enabled synthetic serial fixture; complete disabled/role matrix not independently established for new A–E paths |
| 5 SECURITY DEFINER and NOLOGIN | PASS scoped / SKIP final | 10 named functions, two NOLOGIN roles; exhaustive privileged helpers & final SQL pending |
| 6 Direct app forgery | PASS scoped | Prior SEC-P0-001 attack denied for event/container/membership; additional column ACL checks |
| 7 Original provenance | PASS loose GRN / SKIP remaining | Exact original line, serial, stock and location; pack, return and warranty not ready |
| 8 Concurrency/replay | PASS scoped | Real stock/transfer/GRN/track tests; new workflows pending |
| 9 Full stock conservation | PARTIAL / SKIP remaining | Existing immediate checkout, unpaid reserve/handover/transfer, GRN passed; opening-to-ACTIVE, sealed pack/repack and return/adjustment final workflows absent |
| 10 Negative/phantom/duplicate | PASS scoped / SKIP remaining | Existing race and GRN check; sealed, serial sales/returns not certified |
| 11 Stock ledger/location reconciliation | PASS loose and immediate scopes / SKIP final | Existing real evidence plus new exact GRN count; whole installed historical ledger reconciliation pending |
| 12 Payments/due/refunds/credits/shift | PARTIAL / SKIP remaining | Existing original immediate/service issue/cash and branch guard; paid physical tracked order, full returns/credits and shift lifecycle pending |
| 13 Integer money/COGS | PASS scoped / SKIP final | Existing original price/payment/stock paths tested; full combined historical and COGS scope not independently accepted |
| 14 Duplicate finance/branch posting | PASS scoped / SKIP remaining | Original checkout/cash/collection/replay and GRN AP checks; later physical workflows pending |
| 15 Authenticated real PG18/Fastify | PASS scoped | Fastify inject against actual PG18, not mocked application DB |
| 16 Desktop/mobile Chromium | SKIP operational | Existing R2 6/6 mocked Chromium is not operational; pending combined app |
| 17 Bengali/English UI | SKIP | Final new workflows not yet delivered |
| 18 Capacitor Android | SKIP | Final native build/device not exercised |
| 19 Physical scanner/thermal printer | SKIP | No verified physical device access or hardware evidence |
| 20 Legacy single shop | PASS scoped | G16 runtime and original GRN OFF fixture; full final regression pending |

**FAIL (unexpected regression): none observed in executed suites.** Expected fail-closed behaviors (sealed intake and paid tracked physical orders) mean the corresponding required features remain incomplete, not feature PASS. SKIP means no qualifying evidence, not success.

## Handoff to A00

- No new independently demonstrated runtime defect in the executed scopes. Do not restore generic app DML; new physical pack/serial/finance writers must retain one original authority.
- Final signoff must use A00's exact combined SHA after all A–E delivery, reviewed candidate SQL and per-installation migration lineage. All numbered admission, hardware checks, complete authenticated Web/Android scenarios and cross-branch reconciliation remain RELEASE HOLD.
- Re-run only invalidated/affected suites, plus explicit independently adversarial final matrix; record each actual test, fixture/schema fingerprint, PASS/FAIL/SKIP.
- No production migration, activation, deployment, direct main merge, or final approval.
