# Agent 6 — Migration Governance R7: Explicit-Tenant Pharmacy Claim ACL

**Reviewed A00:** `887ef83e253f250caf6b1303a62862efb15a5cca`
**Date:** 24 November 2026 (Asia/Dhaka)
**Disposition:** **EXPLICIT-ROW TENANT/RLS QA PASS; FULL PROVENANCE/ADMISSION HOLD**
**Authority:** A00 alone controls admission, forward numbering, deployment, release and production database actions.

## Source-first reconciliation and delta classification

- A00 advanced from R6-reviewed `0097c37c9756d04fc1d950f85edd27a6becd1c0d` to `887ef83e253f250caf6b1303a62862efb15a5cca` with **R6 documentation, tracker and Agent3 test-only mixed-source CASH refund improvements**. The GitHub comparison shows **no SQL candidate, registered migration, manifest, permission or database source writer delta**. R6 is already integrated into A00, and MUST NOT be merged blindly a second time.
- Canonical original migrations: **87 immutable**. Existing original pinned QA-only manifest: **110** candidates unchanged. A00-staged nine QA-only unnumbered successors unchanged: one Agent1 one-sided custody, Agent3 original + immediate CASH + A00 ACL, and Agent4 five Pharmacy. Four separately unmerged G10/Agent2 proposals were included only in the independent disposable overlay and are not approved migration numbers.
- A00's latest Agent3 original authenticated PG18 handoff describes mixed-source original CASH refund and Cash Shift test evidence; these source tests were not independently rerun in this R7 governance-only round. No new production finance writer is presumed.
- R2/R3/R4/R5/R6 source hashes/dependencies apply to this unchanged SQL union. **Do not amend the original 87 or 110 history.**

## Independent, fresh disposable PostgreSQL 18 QA

**Command:** `MIG_P0_DISPOSABLE_QA=YES NODE_ENV=test node overlay-a00-887e-pharmacy-tenant-qa.mjs`
**Runner:** `/data/pos/agent6-mig-review-20261124/overlay-a00-887e-pharmacy-tenant-qa.mjs` (local QA scratch, not repository source).
**Runner SHA-256:** `176f03fd8be97ffbe6f4ca46a0354185d5765d7cf0dd9e1596288ed2acc5b9ce`.
**Source pin:** `agent3_immediate_cash_method_successor_UNNUMBERED.sql` SHA-256 `c3d8f579166b253d9838f78562d21f06324b916bda475ba9e81d144285fa5a36`; `a00_agent3_cash_drawer_acl_successor_UNNUMBERED.sql` SHA-256 `7ecb4609aaa0bddc4c3127e4138233a762c1d86115ef0f55f19e8386e4d65121`; other original overlay files unchanged and reused from pinned R2-R6 test.

- Original **87/87 historical migrations** apply PASS; re-run **0 applied, 87 skipped**.
- Original **110/110** QA-only candidates PASS.
- **13/13** additional QA SQL apply PASS in the prior dependency order, including *disposable-only* G10/Agent2 unmerged test derivatives.
- With the complete schema and permission overlay in one disposable transaction, ran **explicit field-complete INSERTs** on `public.pharmacy_g16_reservation_evidence` with syntactically valid UUID values and nonzero quantity, using real `SET LOCAL ROLE`, `app.shop_id` context and independent savepoints to distinguish failed attempts. No row was committed.

### Tenant and role-level results

| Effective role | Cross-tenant explicit INSERT | Same-tenant explicit INSERT |
| --- | --- | --- |
| `ozzyl_app` | **SQLSTATE 42501 / DENIED** | **42501 / DENIED** |
| `ozzyl_g16_bill_poster` | **42501 / DENIED by tenant policy** | **23503 / missing original foreign-key rows** |
| `ozzyl_g16_correction_writer` | **42501 / DENIED** | **42501 / DENIED** |

Actual PostgreSQL `pg_roles` / `pg_has_role` facts:

- `ozzyl_app`: LOGIN=true, SUPERUSER=false, BYPASSRLS=false.
- `ozzyl_g16_bill_poster`: LOGIN=false, SUPERUSER=false, BYPASSRLS=false.
- `ozzyl_g16_correction_writer`: LOGIN=false, SUPERUSER=false, BYPASSRLS=false.
- `ozzyl_app` membership in `ozzyl_g16_bill_poster`: **false**; ability to `SET ROLE` to it: **false**.

**Security interpretation:** The restricted `ozzyl_g16_bill_poster` has an **intentionally granted** `INSERT` privilege on this FORCE-RLS evidence table to serve the canonical `pharmacy_g16_attribute_original_claim` trigger. The same-tenant synthetic row passes role/tenant gating and fails on its deliberately nonexistent original FK dependencies (`23503`). **This does NOT prove that direct insertion of a forged row referencing existing valid original stock/invoice/batch/location records is denied**. It also does not establish a live app exploit: the app is not a member of the internal NOLOGIN role and cannot normally obtain its privileges directly. A00/Agent4 must prove that trusted original writer provenance and conservation cannot be bypassed even with valid referenced facts. Preserve the original necessary trigger writer; do not revoke its rights merely because this limited test was inconclusive.

The R7 rehearsal applied `SET CONSTRAINTS ALL IMMEDIATE` then rolled back; **original 87 migration ledger identical**. The disposable PostgreSQL container was stopped and cleaned. No live or shared DB writes.

## Installed histories and remaining gates

- Last independently reviewed named local running production ledger in R6: `ozzyl-billing`/ `ozzyl_billing`, **72 of 87 installed**, 15 pending, 0 unknown and 0 checksum mismatches, with read-only access. **R7 did not query it again** because this A00 change did not modify SQL/manifest. Other production installations remain **NOT INSPECTED**. No forward numbering is authorized.
- A00 must inspect every authorized actual installed ledger read-only, particularly any alternate electronics 087–092 history, and review a collision-free numbered forward admission/rollback plan rather than reserving unverified 102/103.
- Agent2 G16 old/new original physical custody + restricted G10 money/refund/credit + signed EMI positive atomic posting remains **P0 HOLD**. SQL-overlay apply is not business function PASS.
- Final Pharmacy fully valid-reference role/tenant/provenance negative test, authenticated PostgreSQL/Fastify/claim concurrency, original paid finance/COGS, and Agent5 independent exact-final-SHA combined certificate remain open. Relevant Agent4 reservation/dispatch QA is scoped evidence; ordered dispatch-first is not proof of a simultaneous dispatch-first race.
- Original paired scheduled encrypted DB + private media R2 evidence, independent restoration applicability, merchant/operator and physical Android/peripheral acceptance remain release holds. No production SQL or redundant manual backup was executed.

**Result:** **AGENT 6 R7 COMPLETED / TENANT ISOLATION SQL NEGATIVE TESTS PASS / CLAIM PROVENANCE AND MIGRATION ADMISSION HOLD**. Only this governance documentation is proposed for A00. No historical SQL, application source, main, production database, feature flags or runtime was changed.
