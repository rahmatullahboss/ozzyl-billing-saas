# Agent 6 — Migration governance R3: A00 immediate CASH successor

**Reviewed A00:** `07b01e16880fc571e7d8bca6214d79d014555330`
**Date:** 2026-11-24 (Asia/Dhaka)
**Decision:** **ADMISSION HOLD / no production SQL**
**Scope:** Incremental source-first review of the 11 A00 commits after the R2 source `ce23d5ac8e71bb4dd02ced0e4c7d33fc68f165be`. This is a delta report; preserve and read `AGENT6-MIGRATION-ADMISSION-REVIEW-20261124-R2.md` and its JSON evidence, which A00 has already integrated. Do not replay or replace their historical evidence.

## Source inventory and new proposal

- Existing **87 immutable registered migrations**, ending in `101_commerce_shop_capability_authority.sql`: manifest and original SQL remain unchanged in the reviewed A00 delta.
- Existing **110 ordered original QA-only candidates**: no change in the reviewed A00 delta; prior pinned byte-for-byte hashes reused. None is admitted on production merely by appearing in source.
- Seven previously staged A00 QA-only successor files remain unchanged: Agent 1 one-sided custody (1), Agent 3 original CASH correction (1), Agent 4 Pharmacy (5).
- **Eighth staged successor now present on A00:** `sql/candidates/agent3_immediate_cash_method_successor_UNNUMBERED.sql`, exact source SHA-256 `c3d8f579166b253d9838f78562d21f06324b916bda475ba9e81d144285fa5a36` (Git blob `6ac10f01b70b849c85ef8a01bb83158d24049247`). It must execute **after** `agent3_original_cash_payment_reclassification_UNNUMBERED.sql`. It replaces three original-source functions: `cash_drawer_verify_source()`, `g16_cash_correction_commit_guard()`, and `g16_post_original_cash_payment_adjustment(...)`.
- Agent 2's two funded/positive-backed exchange SQL proposals remain **unmerged** from `task/agent2-active-warranty-exchange-emi-20261123` (`ac18845711aa9d89e9fb0ef6d07bc4d91bfe09f1`). Two older G10 exchange prerequisites designated 102 and 103 also remain **unregistered**. Those numbers are *not* an approved forward reservation.
- Existing alternate installed electronics 087–092 historical-lineage question is unchanged: no guessed renumbering, checksum rewrite or blind bridge.

## Fresh independent disposable PostgreSQL 18 replay

**Runner:** `MIG_P0_DISPOSABLE_QA=YES NODE_ENV=test node overlay-a00-07b01e-additional-qa.mjs` from local, isolated scratch `/data/pos/agent6-mig-review-20261124`. Script SHA-256 `f131d70ed0d22686faf358079e24ed997a32034950796b7759df203801d6f5ca`. New eighth SQL pinned by exact SHA-256 and read from the reviewed A00 GitHub file; previously reviewed seven from the pinned R2 script. The original 87+110 local SQL was cryptographically checked against the source manifest, and the A00 remote diff contains no changes to that base. Test generated its own loopback disposable PostgreSQL 18 Docker database with randomized credentials, never a live or shared database.

1. `MIGRATION_PASS applied=87 skipped=0 ledgerEntries=87`; second migrator invocation `applied=0 skipped=87`.
2. `BASE_110_PASS`: original 110 QA-only candidates in pinned order.
3. **12/12 additional overlay SQL apply PASS**, in dependency order: A1 custody → G10-102 → G10-103 (QA atomic derivative) → Agent2 funded full (QA atomic derivative) → Agent2 positive-backed (QA atomic derivative) → Agent3 original CASH → **Agent3 immediate CASH** → Agent4 claims → handover → partial release → customer return → owner expiry. The original G10/Agent2 SQL bytes were not edited; wrapper stripping was confined to explicitly hashed disposable test derivatives.
4. Catalog after overlay: 495 public functions (480 before); 125 SECURITY DEFINER functions (120 before). **68 added/modified constraints, 0 unvalidated, 9 initially deferred**. New physical tables with applicable RLS/FORCE RLS and views with `security_invoker` follow the R2 catalog results. Function overlap includes three new Agent3 original/immediate replacements, plus previously identified G10 and Pharmacy overlaps.
5. Executed `SET CONSTRAINTS ALL IMMEDIATE` then transaction `ROLLBACK`. Original 87 ledger matched before/after exactly. Disposable database stopped and cleaned. No source checksum, numbered migration, live DB, R2, flags, or production runtime was changed.

**Limit of this evidence:** schema composition and rollback only, not an independently approved 122-candidate authenticated business-workflow test on the exact latest clean combined app SHA. The original Agent 3 owner separately reports authenticated Fastify PG18 coverage for immediate equal-value method reclassification; this governance replay does not certify real merchant cash, signed hardware receipts, or an unapproved amount-only reduction.

## Confirmed P0 ACL defect persists

The **current A00 eighth successor does not fix** the existing `SECURITY DEFINER` privilege leak:

`public.g16_adjust_original_cash_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text)`

Disposable `pg_proc` + `aclexplode` / effective privilege output:

| Property | Observed |
| --- | --- |
| SECURITY DEFINER | true |
| Owner | `ozzyl_owner` |
| search_path | `pg_catalog, public` |
| PUBLIC EXECUTE | **true** |
| `ozzyl_app` EXECUTE | true |
| `ozzyl_g16_bill_poster` effective EXECUTE | **true** (unwanted) |
| `ozzyl_g16_correction_writer` effective EXECUTE | **true** (unwanted) |

**Important limitation:** The function body also checks authenticated OWNER/tenant/session; no unauthorized successful posting was established by this effective-ACL audit. Nevertheless the PUBLIC grant is outside the approved narrow role boundary and is a migration admission blocker.

The minimal **disposable-only** correction from R2 was replayed and independently PASS in the 12-script union:

```sql
REVOKE ALL ON FUNCTION public.g16_adjust_original_cash_drawer(
 uuid,uuid,uuid,text,text,bigint,text,text,text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g16_adjust_original_cash_drawer(
 uuid,uuid,uuid,text,text,bigint,text,text,text
) TO ozzyl_app;
```

Expected and observed after the transaction-local correction: app EXECUTE=true, PUBLIC=false, bill poster=false, correction writer=false. **A00/Agent 3 must own any actual forward-only ACL fix**, then verify original OWNER success, CASHIER/foreign-tenant denial, negative direct SQL, drawer conservation and current-source functional tests. The QA transaction rolled this correction back; no installation changed.

## Rechecked running production ledger (READ ONLY)

Command: `NODE_ENV=test node --import tsx scripts/a00-inspect-deployed-ledger-readonly.mjs` from the local project QA checkout. Returned `READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS`, exit 0, for the verified Docker project `ozzyl-billing` / `ozzyl_billing` database:

- **72 installed / 87 source manifest; 15 pending (087–101)**.
- Unknown filenames: **0**; checksum mismatches: **0**; canonical prefix: **PASS**.
- No database writes. Other installations were **not** inspected, the local default PG socket is not proof of any other installed ledger, and this check does **not** certify final backup restore or the unadmitted 110+12 sources.

## A00 admission dependencies and release decision

1. **P0 ACL:** receive and independently test an original-source narrow EXECUTE correction; do not change installed historical SQL.
2. **P0 historical lineages:** enumerate every authorized actual installed ledger read-only, handle potentially different electronics 087–092 migration filenames using an independently reviewed forward-only bridge; centrally reserve unique successor numbers only after confirming all conflicts and effective dependency order.
3. **P0 source functionality:** preserve the original CASH source/shift/invoice/refund and positive-backed G10/G16 exchange authority. Agent 1's current focused custody PG18 QA and Agent 4's Pharmacy 27/27 plus 17/17 reports are useful scoped evidence, **not** a final 122-candidate cross-module release certificate. Agent 5's latest interim report remains **NO-GO**.
4. **P0 final independent gate:** freeze exact combined A00 SHA and test authenticated PostgreSQL/Fastify permission/RLS, original cash/payment/refund/stock/warranty/Pharmacy/EMI/COGS invariants, rollback/idempotency, historical ledger check, repeat no-op, browser/Android integration, and required real operator/merchant physical evidence. Reuse matching valid focused evidence; do not invent PASS for missing checks.
5. **P0 production recovery:** A00/operations must read-only verify latest existing scheduled encrypted DB + private-media R2 pair and applicable independent restoration evidence for the *actual* installation and approved final schema. Do not run a new manual backup solely for development; if a release gate is missing, HOLD that release.
6. **Boundary:** no final migration numbering or manifest addition, no merge, no production SQL, no live feature activation, no payout or journal changes by Agent 6.

**Disposition:** **GOVERNANCE R3 COMPLETE / ADMISSION HOLD.** Incremental eighth A00 proposal applied and rolled back safely in disposable PG18, but least privilege and final installed-lineage/functionality/recovery gates remain unresolved. A00 is sole admission and release authority.
