# Agent 5 — Independent exact-A00 Pharmacy provenance closure QA v0.9

**Date:** 2026-11-24 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Immutable independently tested A00 integration:** `078202fa4bf704398343689b1052f10da1eda169`  
**Source of truth:** `integration/a00-final-complete-20261122`; this SHA was GitHub HEAD at the start, and identical detached local checkout HEAD at the end.  
**Disposition:** **PHARMACY PROVENANCE CORRECTION — INDEPENDENT SCOPED QA PASS**. The entire V1 is **NO-GO** and this is **NOT** a final release certificate or SQL admission.

## Scope and nonduplication

This A00 SHA adds exactly one new unnumbered / NOT_ADMITTED successor:
`sql/candidates/a00_pharmacy_claim_provenance_writer_successor_UNNUMBERED.sql`, independently verified SHA-256 **`9cd5b59198ec86e453394401d7a4c344453b55b06232b3535a8675cab833030e`**. Agent5 did **not** write, rewrite or replace it. Original 87 numbered migrations, 110 SHA-pinned candidate files, previous nine unnumbered A00 successors and original single physical-stock writer were preserved. Another Agent6 role-isolation proposal is a **different, competing candidate** and was **not** applied or merged.

The A00 successor isolates the pre-existing `pharmacy_g16_attribute_original_claim()` SECURITY DEFINER trigger behind **one private** `ozzyl_g16_pharmacy_claim_attr_writer` role with `NOLOGIN`, no superuser/BYPASSRLS/CREATEROLE privileges, **no members**, and one-way inheritance of the original bill-poster source reads (`INHERIT TRUE, SET FALSE, ADMIN FALSE`). Ordinary `ozzyl_g16_bill_poster` loses direct evidence INSERT, while the private trigger owner keeps that required INSERT. FORCE RLS, existing FK, real original event, one physical source and all stock/COGS APIs remain.

## Independent exact SHA environment

Prepared detached clean worktree `/data/pos/ozzyl-agent5-078-exactqa-20261124` from **exact** commit `078202fa4bf704398343689b1052f10da1eda169`, `npm ci --no-audit --no-fund` PASS, `git rev-parse HEAD` identical before/after. Never used another Agent's dirty files. Two separate Agent5-exclusive `postgres:18-alpine` disposable DBs:

- `ozzyl-agent5-078-55871`, `127.0.0.1:55871/g16qa`: full original Pharmacy posting/races, direct hostile provenance, role graph and original conservation.
- `ozzyl-agent5-078-wholelot-55872`, `127.0.0.1:55872/g16qa`: fresh independent whole-lot transfer/return/quarantine/stock fixtures.

Both stopped and automatically removed (`--rm`). No production connection variables, installed schema edits, real merchant data or external fund transfer.

In **each** disposable database, independently executed:
1. `env A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=<respective-port> node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts`: **PASS**, original **87 registered** ledger rows and pinned **110/110** QA-only source candidates.
2. `env AGENT3_MIXED_DISPOSABLE_QA=YES G16_QA_PORT=<port> node --import tsx scripts/agent3-mixed-refund-nine-overlay-qa.ts`: **PASS 9/9** existing A00 proposed successors in original dependency order; original ledger 87.
3. Independently read and SHA-256-checked the **single original A00 10th successor**, executed its *actual unchanged bytes* in one transaction, verified original ledger remains 87, committed it **only in the disposable DB**. **PASS**.

Thus the **87 + pinned 110 + staged 10** exact-source QA schema was tested, **not** the hypothetical 110+14 union with unmerged Agent2 G10 or competing Agent6 Pharmacy SQL.

## Independently executed acceptance results

| Actual source/test | Observed result | Scope limit |
| --- | --- | --- |
| Original authenticated Fastify/PG18 `scripts/a00-g16-pharmacy-location-http-qa.ts` with all compatible Agent4 posting, FEFO, multi-unit, recall, expiry, original G16 partial/full handover, release/return, supplier/claim/race flags | **32/32 PASS, exit 0**. Three concurrent reservation-first races and one **explicitly ordered**, not simultaneous, dispatch-first control; exact original claim/stock/COGS and retry fences preserved. | Synthetic medicines and independent operator verification fixture, not witnessed licensed physical handover. |
| Separate fresh DB original whole-lot dispatch, split receipt, reverse-origin recovery, quarantine, disposal/loss, supplier return, WAC, FEFO, two-lot bulk hold | **19/19 PASS, exit 0**. Physical/local/global stock and cost sources conserved; wrong batches, stale permission/receipt and replay denied. | Synthetic Fastify/operator data. Flag groups deliberately isolated to avoid known combined-fixture collision. |
| Agent5's **original previously failing** `AGENT5_PHARMACY_CLAIM_DISPOSABLE_QA=YES G16_QA_PORT=55871 node scripts/agent5-pharmacy-evidence-provenance-pg18-qa.mjs` | **PASS, exit 0**. Three baseline app/correction/foreign-shop negative attempts denied SQLSTATE **42501**; same-tenant `ozzyl_g16_bill_poster` valid-FK forged +1 claim now independently **DENIED 42501**; original event sum unchanged. Every hostile transaction ROLLBACK. | Applies to restricted internal database writer; not proof of absence of privileged compromise or every user-level API attack. |
| A00 original `A00_PHARMACY_PROVENANCE_DISPOSABLE_QA=YES G16_QA_PORT=55871 node --import tsx scripts/a00-pharmacy-claim-provenance-pg18-qa.ts` | **PASS, exit 0**. **RED**: temporarily re-grant prior broad bill-poster INSERT within a transaction, reproduce valid-FK phantom +1 (then ROLLBACK). **GREEN**: with final A00 ACL, same-shop bill poster, app/correction and foreign-shop direct inserts **42501**; conservation and original ledger unchanged. | RED is deliberately rolled back; no unapproved SQL persisted outside disposable DB. |
| **Independent Agent5 direct pg_catalog role/permission and conservation audit** (not A00 self-report) | **PASS**: private role no login, no members, no superuser/BYPASSRLS/CREATEROLE; correct one-way inherit/no-set/no-admin membership; poster/app evidence INSERT false, private owner INSERT true; original SECURITY DEFINER function owned by private role, app/poster direct EXECUTE false. **46/46 original source events had exact evidence sum, 0 mismatches.** Foreign-tenant original evidence SELECT count 0 vs own-tenant 54, FORCE RLS true. Original ledger 87. | Strong SQL-effective role boundary + source-event audit in synthetic shop, not live installed tenant review. |
| `npm run typecheck` | **PASS exit 0** | Exact SHA TypeScript. |
| `npm run test:pharmacy:source` | **49/49 PASS, exit 0, 0 fail/skip** | Source unit regression. |

**Security finding disposition:** Agent5 v0.7/v0.8 originally demonstrated a direct same-shop valid-FK internal writer phantom evidence insertion (original 5 vs evidence 6, even after COMMIT in disposable PG18). At the exact corrected A00 SHA, **the same independent permanent hostile regression turned GREEN 42501**, while all observed original required trigger/stock flows remained PASS. This **closes the independently reproduced narrow Pharmacy claim provenance defect at the QA-only candidate level**. It does **not** admit that SQL to production or certify entire V1.

## Agent 6 — actual admission package inputs and nonduplication boundary

Agent 6 must build a reviewed, installation-specific **migration admission package**, not invent or apply new competing candidate SQL:

- Preserve byte identity and existing SHA/installed ledger of original **87 registered migrations**; recognize current **110** cryptographically pinned QA-only candidates. Determine actual dependencies and unique forward-only numbering for every admitted candidate; no overwrite, reassignment, mutation of pinned manifest or unsupported 'everything is installed' claim.
- Account for **exactly these ten A00-staged successors** in dependency order: (1) `agent1_g16_one_sided_serial_custody_UNNUMBERED.sql`; (2) `agent3_original_cash_payment_reclassification_UNNUMBERED.sql`; (3) `agent4_pharmacy_g16_claims_UNNUMBERED.sql`; (4) `agent4_pharmacy_g16_handover_UNNUMBERED.sql`; (5) `agent4_pharmacy_g16_partial_release_UNNUMBERED.sql`; (6) `agent4_pharmacy_g16_customer_return_UNNUMBERED.sql`; (7) `agent4_pharmacy_g16_owner_expiry_UNNUMBERED.sql`; (8) `agent3_immediate_cash_method_successor_UNNUMBERED.sql`; (9) `a00_agent3_cash_drawer_acl_successor_UNNUMBERED.sql`; (10) **the only A00 original** `a00_pharmacy_claim_provenance_writer_successor_UNNUMBERED.sql` SHA-256 `9cd5b59198ec86e453394401d7a4c344453b55b06232b3535a8675cab833030e`. Actual order must be confirmed by DAG/DDL role dependencies (not assumed merely from this listing).
- **Do not admit** Agent6's earlier competing `agent6_pharmacy_claim_owner_isolation_UNNUMBERED.sql` or merge two different private owner roles. Its independent QA may inform review, but source authority is the **single A00 successor** proven above.
- Include **only final explicitly A00-approved Warranty Exchange dependencies** after authenticated original G16 physical old/new serial and restricted G10 refund/credit/invoice/COGS and signed EMI **positive same-transaction PG18 proof**. Inventory exact approved filenames, source SHA-256, role/definer graph, grants, FORCED RLS and cross-schema transactional dependency edges before numbering. **Do not guess or admit external/unmerged Agent2 G10 proposals solely because a hypothetical 110+13/14 trial compiled.** Current A00 still has an ACTIVE posting HOLD.
- Read-only inventory **every authorized installed ledger** (Agent6 previously reported one recognized installation **72/87** with 15 pending; other/alternate 087–092 electronics lineages uninspected). Record prefix, filename+checksum/DB objects, migration gaps/collisions, owners/effective grants, alternate history conflict resolution; prove reproducible apply/restart-skips/rollback on fresh isolated PostgreSQL 18 for each authorized lineage, including negative tenant/RLS/security-definer tests.
- Produce the exact forward migration ordering and checksum/rollback manifest, dependency matrix, authorization evidence, release/restore prerequisites, collision-free admission plan and explicit A00 **GO/NO-GO**. **No production SQL** before approved gate; prepared package is not approval.

## Agent 5 — final release acceptance after A00 freeze

When A00 declares **one immutable complete SHA** plus approved migrations and original positive ACTIVE Warranty Exchange transaction, independently execute the exact combined source against fresh admitted-schema PostgreSQL 18: POS checkout→stock/serial/IMEI→return/refund/COGS; G16 original physical claim, serial handback/new issue and G10 signed-money/EMI same-transaction commit+fail/rollback+replay; source-backed CASH/Bank/Mobile/shift; Pharmacy legitimate reserve/handover/release/FEFO/claim/recall/expiry/returns and forged-claim negative; cross-tenant/branch/role effective grants, 110+10 and approved Warranty dependency migration replay/rollback; Chromium end-to-end; signed Android camera/USB/Bluetooth and real operator/merchant/physical evidence; verified current automatic encrypted DB+private-media joined receipt and applicable independent restore. Record every PASS/FAIL/SKIP and evidence limitations with exact tested SHA. Only then issue an **independent final GO/NO-GO certificate**; do not treat agent self-reports, previous QA versions or this scoped correction PASS as full release acceptance.

**Current release disposition: V1 NO-GO; Pharmacy specific corrected SHA QA PASS; all SQL still NOT_ADMITTED.** No live database, flag, main merge or deployment done.
