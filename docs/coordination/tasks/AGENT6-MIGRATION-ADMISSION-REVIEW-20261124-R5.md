# Agent 6 — R5: Direct PostgreSQL Role Denial Under A00 110+13

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Reviewed exact A00 SHA:** `de25b91ebfdd02357c603ba5783a6d177354a2db`
**Date:** 2026-11-24 Asia/Dhaka
**Decision:** **ACL P0 SQL INVOCATION TEST PASS / MIGRATION ADMISSION HOLD**

## Reconcile with prior integration; no duplicate SQL

R4 (`AGENT6-MIGRATION-ADMISSION-REVIEW-20261124-R4.md`) is **already integrated into this A00 head**. Compared with `5a66c2a1dd39b343bba4f447032d5cbe389fbea8`, this A00 adds R4 documentation, a tracker change, and Agent 2's `src/commerce/exchange-emi-settlement.ts` / `tests/showroom-emi-exchange.test.ts` source/test evidence. **No additional migration SQL, migration manifest file or role-grant SQL was introduced.** The new Agent 2 EMI receipt verification does not satisfy positive original G16 ACTIVE old/new serial + restricted G10 financial writer + signed EMI transaction execution, nor does it change migration numbering authority.

Prior established sources remain unchanged: 87 registered historical migration files, 110 pinned QA-only candidates, 9 A00-staged unnumbered successors (Agent1 one-sided custody, Agent3 original CASH + immediate method + A00 ACL, Agent4 five Pharmacy), and the 4 extra unmerged G10/Agent2 proposals included **only in disposable co-application QA**. Existing R2/R3/R4 reports remain authoritative on source checksums and dependency order; no repeated implementation or re-admission.

### Source-based distinction: the two drawer functions

- Ordered pinned original candidate **#34** `sql/candidates/g16_original_manual_cash_adjustment_UNNUMBERED.sql` adds `cash_drawer_events.g16_manual_request_key` and installs the **canonical** restricted `g16_post_original_manual_drawer`, with effective `ozzyl_app` EXECUTE.
- A different older file `sql/candidates/g16_original_manual_drawer_authority_UNNUMBERED.sql` defines `manual_adjustment_key`, **but that file is not the pinned #34 of the 110-candidate catalog**. Do not silently substitute this divergent file or assume that its column exists on the current canonical 110 schema.
- Agent3 original CASH proposal introduced redundant `g16_adjust_original_cash_drawer` referencing the absent `manual_adjustment_key`; A00's ninth successor `a00_agent3_cash_drawer_acl_successor_UNNUMBERED.sql` intentionally withdraws callable access from `PUBLIC` and `ozzyl_app`, and sets the owner to existing restricted `ozzyl_g16_shift_handover_writer`. This prevents establishing a second drawer authority, while preserving the canonical method.

## Independent real SQL invocation under switched PostgreSQL roles

**Exact test command:** `MIG_P0_DISPOSABLE_QA=YES NODE_ENV=test node overlay-a00-de25-negative-role-qa.mjs`
**Isolated scratch:** `/data/pos/agent6-mig-review-20261124/` (not a committed repo runner).
**Runner SHA-256:** `ace86d0f8a6b580b75817d6622af44306c8496307d61ab2aa292dd30872b282f`.
**Exact staged ACL SQL SHA-256:** `7ecb4609aaa0bddc4c3127e4138233a762c1d86115ef0f55f19e8386e4d65121`.
**Exact immediate CASH SQL SHA-256:** `c3d8f579166b253d9838f78562d21f06324b916bda475ba9e81d144285fa5a36`.

The runner independently reuses the pinned R4 SQL overlay rehearsal and enhances it with session-scoped `SET LOCAL ROLE` for each role, then **actually invokes** the blocked SQL definer, expecting SQLSTATE **42501** (insufficient privilege). Savepoints isolate negative expected errors. All work ran inside a randomized synthetic PostgreSQL 18 Docker database on loopback, not production. Verified:

| PostgreSQL effective role | Redundant function actual `SELECT` invocation | Canonical function effective `EXECUTE` |
|---|---|---|
| `ozzyl_app` | **42501 / PASS denied** | **true** |
| `ozzyl_g16_bill_poster` | **42501 / PASS denied** | false |
| `ozzyl_g16_correction_writer` | **42501 / PASS denied** | false |

Effective definer catalog after A00 successor: redundant function owner `ozzyl_g16_shift_handover_writer`, `SECURITY DEFINER=true`, `PUBLIC EXECUTE=false`. The canonical function still has narrow `ozzyl_app` execution and its existing owner; **canonical positive money posting was not performed in this role-only test**. The role switching tests do not replace authenticated API-level ownership/tenant tests.

Fresh baseline and full union results in the same run:

- Original **87/87 registered migrations** PASS; migrator re-run **0 applied, 87 skipped**.
- Original **110/110 ordered QA candidates** PASS.
- **13/13 additional QA SQL overlays** PASS, including the four non-A00 legacy G10 / Agent 2 test-only derivatives; none became a registered numbered migration.
- **68 changed/added constraints, 0 unvalidated**, and zero PUBLIC EXECUTE on five newly introduced SECURITY DEFINER functions.
- `SET CONSTRAINTS ALL IMMEDIATE`, transaction rollback, original 87 ledger equality and Docker cleanup **PASS**.
- Exit code **0**, no production SQL, no production migration enrollment, no release flags and no source writer changes.

## Current installed ledger check — strictly READ ONLY

Re-ran `NODE_ENV=test node --import tsx scripts/a00-inspect-deployed-ledger-readonly.mjs` in the existing authorized local project QA checkout. Result `READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS`, exit **0**, for the named `ozzyl-billing` Docker project / `ozzyl_billing` database:

**72/87 installed**, **15 pending** (087–101), **0 unknown** filenames, **0 checksum mismatches**, canonical prefix **PASS**, `changedDatabase=false`. **Other production installations were NOT inspected**, and no backup restore was performed. Do not generalize single-installation parity.

## Remaining gates / assignment boundaries

1. **ACL defect — SQL permission proof CLOSED in synthetic PG18**, but any migration admission requires A00 approval, all-installation lineage/forward numbering, and exact-final-SHA authorized original drawer positive + cross-tenant/cashier/role-negative API checks.
2. **Historical-collision P0 remains OPEN:** inspect every authorized installed migration ledger read-only, reconcile different 087–092 electronics variants, protect immutable historical hashes, and only then agree on collision-free forward numbering. Existing QA file names 102 and 103 are not production reservations.
3. **G16 ACTIVE physical+G10 original money+EMI P0 remains OPEN:** the new Agent2 same-transaction EMI evidence is scoped source correctness and does not resolve cross-principal original money/physical authority or constitute a positive atomic exchange.
4. **Pharmacy/Finance cross-module and independent final SHA QA remain OPEN**, including original paid/refund/COGS and direct claimed-lot vs new-reservation race; use qualified Agent4 tests, never label them an independent complete release.
5. Existing approved DB+private-media scheduled backup receipt, independent recovery applicability, real merchant/operator/device acceptance, and final A00-controlled deployment all remain release holds.

**Final disposition:** **AGENT6 R5 DIRECT ROLE ACL QA PASS / MIGRATION ADMISSION HOLD**. No production SQL, schema, manifest, new numbered migration, source implementation, A00 merge, flag activation or deployment by Agent 6.
