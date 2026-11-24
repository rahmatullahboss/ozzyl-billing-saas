# Agent 6 — Migration governance R4: A00 CASH ACL correction verified

**Reviewed A00:** `5a66c2a1dd39b343bba4f447032d5cbe389fbea8`
**Date:** 2026-11-24 (Asia/Dhaka)
**Disposition:** **SQL ACL correction VERIFIED IN DISPOSABLE PG18 / MIGRATION ADMISSION HOLD**
**Authority:** A00 alone reserves migration numbers, admits, merges, enables flags and deploys. Agent 6 made no production database or original SQL changes.

This is the focused delta after R3 (`AGENT6-MIGRATION-ADMISSION-REVIEW-20261124-R3.md`), now included in A00, not a substitute for the pinned history/dependency inventory in R2 and its companion JSON.

## Exact new source and ownership

- New A00 QA-only proposal: `sql/candidates/a00_agent3_cash_drawer_acl_successor_UNNUMBERED.sql`.
- Pinned SHA-256 of its exact downloaded source bytes: `7ecb4609aaa0bddc4c3127e4138233a762c1d86115ef0f55f19e8386e4d65121`; Git blob `47244ae0f921fa3b88731a0d6b7f3e8686cac2c6`.
- Depends on the staged original Agent 3 CASH proposal. It does **not** mutate any of the 87 registered SQL, the original 110 SHA-pinned QA candidates, or the eighth Agent 3 immediate CASH proposal.
- A00 identified `g16_adjust_original_cash_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text)` as a redundant, uncalled legacy proposed function, referencing `manual_adjustment_key` absent in the canonical proposed schema. The original production-facing adjustment API instead calls `g16_post_original_manual_drawer`, which remains the authority. The new successor preserves this original canonical writer and **deliberately withdraws** app EXECUTE from the redundant definer (unlike R3's earlier narrower app-grant experiment). It changes the redundant function's ownership to existing `ozzyl_g16_shift_handover_writer`, and revokes `PUBLIC,ozzyl_app` execute. It does not add any new writer or ledger.

## Independent fresh PostgreSQL 18 rehearsal

**Command:** `MIG_P0_DISPOSABLE_QA=YES NODE_ENV=test node overlay-a00-5a66-acl-qa.mjs` in isolated local QA scratch `/data/pos/agent6-mig-review-20261124`. Runner SHA-256: `b3a40ff7c4de1280253997d1d5f8fb8cb88d468c7e53ca265f14c38ae38114bf`. The runner uses a randomized loopback Docker PostgreSQL 18 installation, pins both new A00 source files to exact SHA-256, reuses original R2 pinned candidate data, and independently checks final effective catalog permissions before rollback.

- `MIGRATION_PASS`: 87 historical migrations applied; replay applied 0 and skipped 87. Original source SHA256 and ledger unchanged.
- `BASE_110_PASS`: all 110 original unadmitted QA candidate files applied in order.
- **13/13 additional SQL proposal apply PASS:** Agent 1 one-sided custody, older G10-102 and G10-103 prerequisites, Agent 2 funded full and positive backing, Agent 3 original CASH, Agent 3 immediate CASH, Agent 4 claims/handover/partial-release/customer-return/owner-expiry, and the new A00 drawer ACL successor last.
- The G10-103 and two Agent 2 SQL scripts were applied as explicitly hashed transaction-wrapper-free **disposable derivatives**; their original bytes were not changed or admitted.
- After all 13: 495 public functions vs 480 baseline; 125 SECURITY DEFINER vs 120; **68 changed/added constraints, zero unvalidated**, nine initially deferred. Five new SECURITY DEFINER signatures; **zero of those five has PUBLIC EXECUTE**. Overlapping replaced functions include original/immediate CASH guards, G10 allocation, Pharmacy and the now-owned redundant CASH function.
- Proven effective ACL (after *the new A00 SQL*, not after an ad hoc QA-only grant):

| Function | Definer | Owner | app EXECUTE | bill poster | correction writer | PUBLIC EXECUTE |
|---|---|---|---|---|---|---|
| `g16_adjust_original_cash_drawer` (redundant) | true | `ozzyl_g16_shift_handover_writer` | **false** | false | false | **false** |
| `g16_post_original_manual_drawer` (canonical) | true | `ozzyl_g16_shift_handover_writer` | **true** | false | false | **false** |

- `SET CONSTRAINTS ALL IMMEDIATE`, then complete transaction rollback **PASS**; original 87 `schema_migrations` rows and catalog count unchanged after rollback. Disposable database stopped and cleaned.
- This is a **schema composition, permission and rollback** PASS only. It does **not** itself demonstrate authorized real merchant money movement or latest clean-SHA authenticated POS/Pharmacy/Exchange/EMI end-to-end acceptance. A00's separate original Fastify evidence reports 6/6 canonical drawer and original immediate method correction PASS on a narrower synthetic combined schema; it remains separately scoped, not equivalent to this full 13-successor SQL union.

## Actual installed production ledger read-only observation

`NODE_ENV=test node --import tsx scripts/a00-inspect-deployed-ledger-readonly.mjs` → `READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS`, exit 0, for explicitly recognized Docker Compose project `ozzyl-billing`, database `ozzyl_billing`:

- Installed **72** of the **87** registered canonical manifest entries; remaining **15** are `087`–`101`.
- Unknown files: **0**; checksum mismatch: **0**; history prefix **PASS**.
- No writes to that database; this is **not** evidence of other installations, a restore or a right to apply SQL. Other installed-ledger lineages remain **NOT CERTIFIED**.

## Admission gates remaining with A00

1. **ACL candidate correction verified at SQL level**; formal forward-only SQL admission remains unapproved. A00 must decide whether to retain the redundant locked-down function or retire it in a new additive safe change without rewriting historical bytes. Verify original owner manual drawer positive flow and cashier/foreign-app/direct SQL negative cases on the final frozen version; preserve existing original drawer writer.
2. **All installed ledgers:** read-only inspect every authorized installation, including whether any alternate historical electronics `087`–`092` lineage exists; reject unknown names, checksum/gap conflicts, and reserve uniquely numbered forward additions centrally only against actual ledgers. Existing filenames `102` and `103` in G10 candidates are NOT reservations.
3. **Agent 2 exchange:** the G16 original physical writer vs restricted G10 money executor cross-role identity/atomic posting remains P0; unmerged funded and positive-backed candidates are QA-only. A SQL overlay PASS is not original money/serial/EMI acceptance.
4. **Agent 4 Pharmacy:** original combined role/claimed-stock race, supplier return/transfer, original return/refund/COGS, independent verifier, external operator and device evidence remain conditions for release. Reuse exact source-scoped 31/31 and 17/17 A00 Agent 4 evidence; do not overstate it as final full-union production approval.
5. **Independent final SHA and recovery:** A00/Agent 5 need one frozen exact-SHA, affected authenticated Fastify/PostgreSQL/tenant/RLS and stock/money regressions, real merchant/cash evidence and applicable existing scheduled encrypted DB+private-media R2 receipt and independent restore/rollback plan. HOLD production if a gate is missing, without blocking unrelated source work.

**Final state:** **R4 DELIVERED / ACL SQL-LEVEL P0 FIX VERIFIED / MIGRATION ADMISSION HOLD**. No historical migration renumbering, source alteration, main merge, production SQL, flag activation, backup operation or deployment by Agent 6.
