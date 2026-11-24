# Agent 6 — Exact A00 078202fa Pharmacy Security Certification & Migration Admission Package

**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Frozen *review target*, not release freeze:** `integration/a00-final-complete-20261122@078202fa4bf704398343689b1052f10da1eda169`  
**Date:** 24 November 2026 (Asia/Dhaka)  
**Disposition:** **PHARMACY PROVENANCE INDEPENDENT SCOPED PASS / SOURCE ADMISSION INVENTORY VERIFIED / MIGRATION AND V1 RELEASE HOLD**.

This is an Agent 6 review/handoff, not an Agent 5 final GO certificate, not a forward migration numbering approval, and not a production release authorization. No historical SQL edits, new competing Pharmacy SQL, `main` merge, live SQL, feature flags, manual backup or deployment occurred.

## 1. Exact current source / no duplicate correction

- GitHub target `078202fa...` verified as the A00 integration HEAD during review, with **one** new staged and **NOT_ADMITTED** Pharmacy provenance correction: `sql/candidates/a00_pharmacy_claim_provenance_writer_successor_UNNUMBERED.sql`. Exact SHA-256: `9cd5b59198ec86e453394401d7a4c344453b55b06232b3535a8675cab833030e`; Git blob `3e60f5bd8e22731cb8e95dbd662c5e3a07c95a51`.
- A00 has already reconciled Agent6's older QA branch `qa/agent6-pharmacy-claim-owner-isolation-20261124`. **DO NOT MERGE** that branch's different SQL or create a second private role; use only the A00 correction and its permanent tests. A00's exact SQL uses private `ozzyl_g16_pharmacy_claim_attr_writer` and explicit non-inheritable reverse membership safeguards.
- Source packages and original 87/110 migration bytes unchanged. Current staged **ten** A00 successors are the prior Agent1 custody, Agent3 original CASH, Agent3 immediate CASH, Agent4 five Pharmacy, A00 drawer ACL, and the *single* A00 claim-provenance correction. They remain UNNUMBERED/QA_ONLY.
- The restricted `ozzyl_g16_bill_poster` originally had discretionary INSERT on the batch-evidence table, with valid-FK forgery independently reproduced by Agent5 on old QA SQL. Current A00 moves the original existing claim-trigger's SECURITY DEFINER owner to a private `NOLOGIN,NOBYPASSRLS,NOSUPERUSER` role, preserves the original `location_stock_events` trigger body, the shop FORCE-RLS policy, all original stock/money/COGS writers, and revokes direct INSERT from the poster. Its role membership is one-way `GRANT ozzyl_g16_bill_poster TO ozzyl_g16_pharmacy_claim_attr_writer WITH INHERIT TRUE, SET FALSE, ADMIN FALSE`, not the reverse.

## 2. Independent fresh exact-SHA PostgreSQL 18 execution

Independent local test runner `/data/pos/agent6-mig-review-20261124/agent6-a00-0782-independent-pharmacy.mjs`, SHA256 `456d1fe7dbf06c874e9110f2d9c4af1066424f88fec89dd3f95d1a12ed3b4e63`.

**Command:** `AGENT6_CLAIM_DISPOSABLE_QA=YES NODE_ENV=test node agent6-a00-0782-independent-pharmacy.mjs` (in isolated Agent6 scratch). It requires an exact detached source `HEAD=078202fa...`, pins all nine prior staged SQL Git blob hashes, pins the tenth source by SHA-256 and tests **real original sources**, not a recreated Pharmacy implementation.

The runner created a single random, labelled disposable `postgres:18-alpine` on loopback `127.0.0.1:55869/g16qa`, with no inherited production DB URLs, and destroyed its own container on completion. Actual results, exit **0**, duration approx. 42 s:

| Independent check | Exact observed result |
| --- | --- |
| Immutable source | `EXACT_SOURCE_SHA_PASS 078202fa4bf704398343689b1052f10da1eda169` |
| Canonical migration creation | **87/87** original immutable migrations applied |
| Pinned ordered existing QA candidates | **110/110** byte-verified and applied |
| Pre-existing nine A00 successors | **9/9** exact Git blob SQL bytes, applied in dependency order |
| Single A00 provenance successor | **PASS**; only the existing `a00_pharmacy_claim_provenance_writer_successor_UNNUMBERED.sql` added in disposable QA |
| Original authenticated Fastify/PostgreSQL Pharmacy | **31/31 PASS** |
| A00 permanent red/green valid-FK provenance regression | **PASS**; old permission temporarily restored within rollback-only RED control, current GREEN **42501** |
| Pre-existing Agent5 independent adversarial script, *rerun by Agent6* | **PASS**, valid-FK forged claim denied **42501** |
| Additional genuinely existing same-product batch, same source event | Restricted bill-poster direct INSERT **42501**, original source event **5**, claim sum **5**, unchanged |
| Private-role effective graph and original trigger | app and bill poster **not members** of child; child **zero members**; no elevated-login role; original trigger still active, correct private owner |
| Original installed QA ledger | **87 exact rows unchanged** before/after |
| Cleanup | labelled disposable PostgreSQL 18 database/container destroyed |

The 31 real Fastify tests covered original FEFO batch splits, RESERVE, partial/final HANDOVER, RELEASE, exact stock/location conservation, supplier partial return and handover race, claimed whole-lot transfer block, recall/expiry, quarantine/disposal, box/carton/strip, partial return, cross-tenant read denial, current-session role requirements, and reservation-vs-dispatch. Concurrent race results were **three reservation-first** plus one **ordered** dispatch-first control; do not present the fourth as simultaneous.

**Important boundary:** original Fastify/PG18 and SQL source were tested using a synthetic, operator-verified fixture. No real merchant/pharmacist/operator approval, patient drug handling, physical money, provider settlement, signed Android device or real printer was certified. The Agent5 script was independently executed here by Agent6, which does not replace Agent5's independent final release certification.

Additional independently executed against the same exact source checkout:

- `npm run test:pharmacy:source`: **49/49 PASS; 0 fail, 0 skip**.
- `npm run typecheck`: **PASS, exit 0**.

## 3. Auditable machine-readable source/admission inventory

Source-only package: `docs/coordination/tasks/AGENT6-A00-078202FA-MIGRATION-ADMISSION-PACKAGE-20261124.json`.

Independent generator pinned the exact `078202fa...` Git HEAD and validated:

- **87/87 registered SQL filename/order/bytes/SHA-256** against historical R2 checksum evidence and `src/migration-manifest.ts`.
- **110/110** existing original ordered QA SQL candidate file bytes and SHA-256 against the immutable `A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json` (manifest SHA-256 `172e0467b0330018886209629897b8146c7dfed335b9b8244aea148780aab7ee`).
- **10/10** current staged successor SQL Git blob SHA and SHA-256, byte lengths, relative QA-only dependency order and `productionNumber:null`.
- Exact package SHA-256 when generated locally: `d84adfce409a44f14a457c23fd65756eae177c917f1b3260f0f6e9b42e91be16`.

**Portable, checked source-only verifier**: `scripts/agent6-a00-0782-admission-readonly-preflight.mjs`. It does not open a DB, run SQL, rewrite files or reserve numbers. It rechecks Git ancestry, immutable historical 87 files, exact ordered 110 manifest, all 10 successor blobs, no duplicates, dependency predecessor order and HOLD status.

The verifier was executed in the exact detached checkout via a scratch package path override and returned `AGENT6_0782_ADMISSION_SOURCE_PIN_PASS` with **87 + 110 + 10**, Warranty approved dependencies **0** and `ADMISSION_HOLD`. Once this QA-only branch is checked out, running from its repo root with the committed package requires no path override:

```bash
node scripts/agent6-a00-0782-admission-readonly-preflight.mjs
```

**Source hash PASS is not a safe production SQL rollout signal.**

## 4. Installed DB ledger, version collisions and backups

The existing named `ozzyl-billing` Compose PostgreSQL database was inspected through the repository's bounded **READ-ONLY** helper:

`NODE_ENV=test node --import tsx scripts/a00-inspect-deployed-ledger-readonly.mjs`

Observed: **72 installed of 87**, **15 pending** (087–101), **0 unknown**, **0 checksum mismatches**, current-prefix PASS, `changedDatabase=false`. The other authorized installations were **not** inspected; therefore the full fleet lineage remains unproven. Do not claim rollout-ready 87 even for this single DB: 15 canonical entries are not yet installed there.

Existing R2 historical ledger review additionally identified alternative electronics **087–092** name/hash collisions with current canonical **087–092** retail/pharmacy files; byte-identical renamed canonical source entries **095–100** do not automatically reconcile an already-installed alternative ledger. Each installation requires read-only source-linked history inspection and, if necessary, a separately designed and approved **forward-only bridge**. Never rename/rewrite installed history or blindly reserve next numbers.

The safe paired R2 backup **metadata-only** checker:

`NODE_ENV=test node scripts/a00-audit-paired-r2-v2-log-readonly.mjs`

returned `A00_PAIRED_V2_LOG_METADATA_PASS` and latest paired DB/private-media log receipt **2026-11-24T03:25:01.250Z**, with metadata pattern/digest format verified, **1 media object**, 17-second archive pairing interval. **No R2 GET and no independent restore** were performed; this check does not authorize release.

## 5. Warranty Exchange — dependency inventory incomplete, NO admission

Latest observed Agent2 task source: `task/agent2-active-g16-original-posting-20261124@668a6883921c4f6a298126d1042d5be46528b869` (unmerged/diverged from exact A00). This is a **branch snapshot, not final approved migration content**.

The following are only candidate dependency groups, **not A00-approved registered migrations**:

1. Historical G10 unadmitted `102_g10_non_cash_exchange_allocation.sql`; `103_g10_physical_cash_split_evidence.sql` (103 has top-level BEGIN/COMMIT; prior derivative is test-only).
2. Agent2 legacy `agent2_g10_funded_full_return_UNNUMBERED.sql` and `agent2_g10_funded_positive_backing_UNNUMBERED.sql`.
3. Agent2 `agent2_g16_warranty_exchange_source_locks_UNNUMBERED.sql` and `agent2_g16_warranty_return_commit_fence_UNNUMBERED.sql`, with source/claim-scoped locks, nonstock partial physical return and abort-only POST fencing.

**P0 remains:** original G16 stock/serial requires the `ozzyl_app` `session_user`, whereas original dedicated G10 `EXCHANGE_CREDIT` allocation requires a distinct restricted exchange-writer login. `SET ROLE` does not change `session_user`; separate DB connections do not provide one transaction. Agent2's protected new return helper currently exposes `postingAllowed:false`/abort fence. No independently demonstrated positive ACTIVE original old-serial return + replacement issue + original paid-backed G10 allocation/collection/refund + signed EMI + COGS + claim resolution committed atomically in one authenticated PostgreSQL 18 transaction.

The migration package deliberately sets `warrantyAdmission.approvedToStage=[]`, `agent2WarrantyFinalDependencies=false`, `productionNumber=null` for all staged A00 SQL. Only after Agent1/2/3/A00 agree on an original constrained transaction capability, Agent2 provides one final exact source SHA, and Agent5 independently passes both positive and negative combined PG18 can A00 approve any Warranty SQL for the actual numbered plan.

**Do not conflate source-file prefixes 102/103 with reserved production migration numbers.**

## 6. Admission sequence and A00 authority

1. Preserve immutable 87 registered SQL/checksums; verify every authorized actual installed ledger, including alternative 087–092, read-only.
2. Verify pinned 110 candidate manifest and final effective SQL bodies/owner/privileges. Admit none merely on account of synthetic QA success.
3. Audit/approve all ten current A00 successor dependencies in one source-respecting order; independently verify the private Pharmacy role graph, FORCE RLS, original valid-FK red/green and cross-tenant negatives.
4. Finish and approve **final** Warranty Exchange physical, money, EMI and migration dependencies with real positive one-PoolClient posting, exact receipts, rollback, tenant/RLS and duplicate replay. Until then there is **no complete migration number allocation**.
5. Freeze one completed combined A00 SHA; run independent Agent5 full migrated populated PG18, existing ledgers/alternate lineage, code/browser/Android/security, signed receipts, money/stock/COGS, fail-closed gates and rollback. Record actual SHA, commands, results and reasons for any skip.
6. Inspect existing automatic paired encrypted DB + private-media recovery applicability to the actual installation and target schema. No redundant manual development backup.
7. Only A00, after all approval evidence, can assign collision-free forward-only numbers, admit original candidates, merge/release and deploy. No unapproved production SQL/flags/GO.

**Final status: PHARMACY EXACT-SHA CERTIFIED FOR TESTED SCOPE; 87/110/10 HASH INVENTORY COMPLETE; FINAL WARRANTY DEPENDENCIES NOT YET APPROVED; MIGRATION ADMISSION HOLD; V1 NO-GO.**
