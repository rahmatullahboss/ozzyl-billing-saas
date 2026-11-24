# Agent 6 — R8: Pharmacy evidence forgery security successor and original functional QA

**Source reviewed:** `integration/a00-final-complete-20261122@8988582e187355adaefe147c4986edf3ddbb012b`  
**Date:** 2026-11-24 (Asia/Dhaka)  
**Disposition:** **PROPOSED SECURITY REMEDIATION / DISPOSABLE PG18 SQL & AUTHENTICATED PHARMACY QA PASS / MIGRATION ADMISSION HOLD**  
**Owner boundaries:** A00 alone owns final SQL admission, numbering, merge, production and deployment. Agent 4 owns the Pharmacy original event/writer and must independently review this candidate. Agent 5 owns independent final acceptance. No production changes.

## Critical prior finding: independent security FAIL, not merely a speculative issue

Agent 5's [v0.7 evidence](AGENT-5-INDEPENDENT-PHARMACY-CLAIM-FORGERY-20261124-v0.7.md) established that the **current staged 110+9 QA schema** permits a direct INSERT by restricted `ozzyl_g16_bill_poster` into `pharmacy_g16_reservation_evidence` with an actual existing same-tenant original RESERVE event and a different valid same-product batch, resulting in **original event 5 units, batch attribution 6 units**. The forged extra 1 was independently committed and persisted in disposable PostgreSQL 18. FORCE RLS, FK validity and immutable UPDATE/DELETE are insufficient to bind discretionary INSERT to the original source-event transaction. The `ozzyl_app` runtime did **not** have direct INSERT nor membership of the restricted role. This is an **internal restricted-role authorization/conservation defect in not-admitted QA SQL**, not a proven installed production exploit.

A00's latest integration has **registered this security HOLD**; no migration-source fix was already merged at the reviewed SHA. R7's prior fabricated references (FK error) were only a scoped denial, not a demonstration that a valid forged row is rejected. This R8 addresses that exact gap, without replaying or overwriting Agent 5's independent finding.

## Proposed, unadmitted, isolated SQL successor

New **one file** on Agent 6's separate QA branch:

`sql/candidates/agent6_pharmacy_claim_owner_isolation_UNNUMBERED.sql`  
Exact bytes SHA-256: `8979451ddc577089f9c639926beb9ea717c0774f7d2b94853fcb18c13a8e207b`.  
Git blob SHA: `f76e61856557dee169ab602e796238da27fa2624`.

It must be staged **after the five already current Agent4 Pharmacy successors and the A00 CASH ACL successor**. It proposes to:

1. Create a new private `ozzyl_g16_pharmacy_claim_writer` role **NOLOGIN, NOSUPERUSER, NOBYPASSRLS, NOCREATEROLE, NOCREATEDB, NOREPLICATION, INHERIT**. Deliberately fail if the name already exists; do not inherit or overwrite an unrelated installed role.
2. Let this child role inherit `ozzyl_g16_bill_poster`'s existing original-claim read/lock powers via directed membership `GRANT ozzyl_g16_bill_poster TO ozzyl_g16_pharmacy_claim_writer WITH INHERIT TRUE, SET FALSE, ADMIN FALSE`. This does **not** grant the poster or the app membership of the new role.
3. Grant the new child role only the **new** evidence-table INSERT required for original batch-attribution insertion, and revoke that table's discretionary INSERT from the broader `ozzyl_g16_bill_poster`.
4. Change the existing `SECURITY DEFINER` function `pharmacy_g16_attribute_original_claim()` to the private child owner. Preserve the same original function body, installed trigger, original source-event writer, foreign keys, FORCE RLS, batch FEFO, original table, original money and COGS paths. Revoke function EXECUTE from ordinary app/executor/poster/PUBLIC; original stock-event trigger remains capable of invoking it.

**Role risk:** this is a narrow owner-boundary candidate requiring a reviewed CREATEROLE-capable migration executor, approved role dependency/inheritance, installed-role collision inventory and final authenticated tests. It does not prove protection if a future privileged SQL executor is itself compromised or given direct membership of the child; A00 must guard grants and preserve no app/ordinary-user role assumption. **It is not production-ready merely because the disposable test passed.**

## Independent schema/ACL rehearsal — 87 + 110 + 14 hypothetical overlays

In isolated scratch `/data/pos/agent6-mig-review-20261124`:

`MIG_P0_DISPOSABLE_QA=YES NODE_ENV=test node overlay-a00-8988-claim-role-isolation-qa.mjs`

Runner SHA-256: `d2d3d79d3da6c43248acdae91d6deb0ab26dcb4a8d6742751059d9d72e742254`.

- Original **87/87 registered migrations PASS**, migrator re-run **87 skipped / 0 applied**; established **110/110 SHA-pinned** QA candidate baseline PASS.
- **14/14 additional overlay proposals apply PASS** in the preserved dependency order. The 14 include **four separately unmerged legacy G10/Agent2 SQL test derivatives** as well as current A00 nine and the new Agent6 proposal. The four are *not* registered or staged in A00; this is a hypothetical schema union only.
- New owner verified exactly `ozzyl_g16_pharmacy_claim_writer`, function `SECURITY DEFINER=true`; child role `LOGIN=false`, `SUPERUSER=false`, `BYPASSRLS=false`, `CREATEROLE=false`.
- `ozzyl_g16_bill_poster` evidence INSERT **false**; child INSERT **true**; `ozzyl_app` and poster cannot `SET ROLE` child; child inherits poster authority strictly one way.
- Explicit same-tenant direct INSERT through each of `ozzyl_app`, `ozzyl_g16_bill_poster`, `ozzyl_g16_correction_writer`: **42501 DENIED / 3/3 PASS**.
- `SET CONSTRAINTS ALL IMMEDIATE` then full transaction **ROLLBACK PASS**; original 87-row ledger unchanged, disposable PG18 deleted.

## Positive original posting plus real-valid-reference forgery negative — 87 + 110 + 10

Second, independently constructed disposable PG18 test using a **clean, prior-reviewed A00-derived Agent4 PR #134 source checkout** (not an immutable checkout of current `8988582e`, whose changes are QA test/docs rather than Pharmacy business writers), exact nine A00 SQL files pinned by the GitHub **blob SHA of every file**, and the identical new candidate SQL SHA-256.

**Local command:**

`AGENT6_CLAIM_DISPOSABLE_QA=YES NODE_ENV=test node agent6-pharmacy-claim-functional-pg18-qa.mjs`

Local scratch runner: `/data/pos/agent6-mig-review-20261124/agent6-pharmacy-claim-functional-pg18-qa.mjs`.  
Final runner SHA-256: `5443a2d37c1e9fe5c20f4af38be4d273b71aa6291c4ebb84251f4bbacfd1fe37`.

The runner creates a random private Docker `postgres:18-alpine` on a free loopback 55xxx port, **requires disposable QA opt-in**, verifies expected DB identity/version, invokes the original migrator, installs original 110 pinned candidates and **exactly nine A00 SQL** in the source-first dependency order, then the new role-isolation proposal. It commits SQL **only in the disposable database** so that original Fastify can perform real operations; records the baseline 87 checksum ledger and checks it again after all tests.

- Baseline **87 + 110 PASS**; nine original A00 successor SQL (Agent1 custody, Agent3 original + immediate CASH, Agent4 five Pharmacy, A00 ACL) **9/9 applied**, and new isolated role SQL **PASS**. This is a different, realistic **110+10 QA-only** scope from the separate hypothetical 110+14 overlay.
- Exact effective privilege after successor: `ozzyl_g16_bill_poster INSERT=false`, new trigger-owner `INSERT=true`, original `pharmacy_g16_attribute_original_claim()` owner is private role.
- **10/10 original authenticated Fastify/PG18 PASS** on a first run, including real original FEFO reserve, split exact batch, partial/final handover, release, RLS and stock conservation. Using original existing RESERVE 5 and valid alternate batch reference, direct bill-poster forged INSERT returned **42501**; event and claim remained **5 → 5** (unlike Agent5's unpatched 5 → 6).
- Enhanced flags on a **second clean disposable run**: **31/31 original authenticated Fastify/PostgreSQL18 PASS**, including handover, FEFO, paid-source claim movements, owner recall/expiry, partial return, supplier partial return and race, destination reserved-batch protection, concurrent claimed reservation, three genuine reservation-first vs dispatch races and one explicitly ordered dispatch-first control. The final test reported `PHARMACY_LOCATION_SUMMARY 31/31 PASS`.
- **After that 31-case positive run, forged-row test used existing original event, invoice line, product, location and a genuinely existing alternate same-product batch**. Restricted bill-poster direct INSERT received SQLSTATE **42501**, and original event/attribution remained **1 → 1**. No need to invent nonexistent FK IDs; all references had been read from actual synthetic original receipts. Original 87-row ledger still equal.
- Every disposable database was stopped and destroyed. The initial trial with fixed port `55942` hit an occupied loopback port and **never started**; it did not touch another container. Runner was revised to choose a free QA port, yielding both successful 10-case and 31-case executions. The genuine source regression was not forced to pass by deleting source or weakening assertions.

**Evidence limitations:** authentic Fastify/PostgreSQL original functions and database source were exercised, but the 31-case tests ran on the clean earlier PR #134-derived backend checkout, NOT an independently frozen newest full A00 source SHA. This is not an independently authenticated full original React checkout UI, external pharmacist inspection, device print, signed Android package, money settlement, or live merchant proof. No real production stock, customer or ledger was mutated. Agent5 must independently reproduce the positive 31/31 and valid-reference negative case against the exact A00 final combined source before this SQL may be admitted.

## Final admission checklist for A00/Agent4/Agent5

1. **Independently review the private role model**, role grants/default PUBLIC grants, CREATEROLE and installed role collision preconditions, tenant/FORCE RLS and positive original trigger invocation. Guarantee the child cannot be assumed by `ozzyl_app`, poster or correction writer; the canonical trigger's SQL body remains the single source; no competing stock/claim writer.
2. **Merge is NOT authorized from this report.** If accepted, stage the one unnumbered successor after all dependencies, assign an actual unique forward migration number only after all *authorized installed history* read-only reconciliation and alternate 087–092 version collision analysis. Preserve all 87 historical migration bytes, 110 manifest candidate hashes and unmerged Agent2 original source.
3. **Require independent adversarial regression:** exactly reproduce Agent5's **valid 5 → 6** forged original-reference case on the approved new schema and prove **42501 with 5 unchanged**. Then prove legitimate original 2-batch FEFO reserve, HANDOVER, RELEASE, inspected returns, warranty/COGS effects, replay, concurrency and denied foreign tenant and revoked actors at the exact final SHA. Test original complete connected browser/Android separately.
4. **Do not confuse this security fix with Active G16 warranty exchange completion.** Agent2's original serial/custody + restricted G10 money/refund/internal credit + signed EMI atomic posting remains P0 HOLD and may require additional forward SQL.
5. **Keep V1 release blocked** pending Agent5 final independent signed same-SHA GO, production installation/recovery/backup pair, actual merchant/operator/physical device acceptance, cash/provider reconciliation and A00-controlled deployment.

**Decision:** **R8 SQL CANDIDATE + POSITIVE AND ADVERSARIAL DISPOSABLE QA EVIDENCE DELIVERED; SECURITY REMEDIATION PROPOSED, NOT ADMITTED.** Main, A00, historical SQL/manifest, all production data, feature flags and deployment remain unchanged.
