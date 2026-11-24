# AGENT 6 — A00 ce23 forward-only migration admission audit (revision 2)

**Audited A00:** `ce23d5ac8e71bb4dd02ced0e4c7d33fc68f165be` · **Date:** 24 November 2026 (Asia/Dhaka) · **Decision:** **HOLD**.
**Authority boundary:** Agent 6 reviewed history, read-only ledgers, SQL and synthetic data only. A00 exclusively admits and numbers SQL, merges, releases and deploys. No production DB, cron, R2, flags or historical migration bytes changed.

## Inventory and source reconciliation

- Original A00 registered migrations: **87 immutable** through `101_commerce_shop_capability_authority.sql`. Exact file hashes and historical filename list are in companion [R2 JSON](AGENT6-MIGRATION-ADMISSION-REVIEW-20261124-R2.json).
- Existing established ordered A00 unnumbered/NOT_ADMITTED catalog: **110**, byte-verified, unchanged by the subsequent 29 A00 commits from `b740d555` to `ce23d5ac`. Original pinned catalog and SHA256 remain in the companion R2 JSON.
- **Seven successor unnumbered SQL files already staged on A00, not registered/admitted:** Agent 1 serial one-sided custody (one); Agent 3 original cash payment reclassification (one); Agent 4 claims, handover, partial release, customer return, owner expiry (five). Do **not** restage them from divergent branches.
- **Two legacy G10 Agent 2 SQL successors remain on Agent 2 branch** `ac188457`, not A00: funded full return and positive backing. The historical unadmitted `102_g10_non_cash_exchange_allocation.sql` and `103_g10_physical_cash_split_evidence.sql` are separate proposed prerequisites, **not** registered numbers.
- The A00 pharmacy claims SQL is **revised** compared with the first Agent 6 review. Current `agent4_pharmacy_g16_claims_UNNUMBERED.sql` SHA256: `44945f497d6dc82e4d561fa435c83c1589d43f01d6f0f13e64c2343e5dc34308`, replacing the pre-stage reviewed `45b40fff...`. Other six staged successor bytes used in this recheck were pinned exactly to current A00.
- Historical alternate installed-electronics source lineage has six **different filename/version pairings at 087–092**, byte-identical by purpose to canonical later 095–100. Existing reference QA proves an additive bridge possible on synthetic alternate lineage, **not** that any alternate installation currently exists or has approved bridging. Never alter already-recorded filename/checksum/applied timestamp or rename old SQL.

## Read-only installed ledger and backup observations

| Installation | Result | Meaning |
| --- | --- | --- |
| Actual running production `ozzyl-billing` PostgreSQL | **72 recorded / 87 expected, checksum mismatch 0, unknown 0, prefix PASS, 15 pending** | `node --import tsx scripts/a00-inspect-deployed-ledger-readonly.mjs` exited 0; source-matched current installation; no database write |
| Default local PG18 `127.0.0.1:55492` | **BLOCKED: ECONNREFUSED** | Not started, not misreported as empty or certified |
| Every other potentially relevant installation | **NOT CERTIFIED** | A00/operations must produce the authorized complete installation registry and read-only lineage evidence |

Existing scheduled encrypted PostgreSQL plus private-media R2 backup log: **26** successful markers; latest `2026-11-24T03:25:01.250Z` (09:25:01 Bangladesh); one private-media object and one active reference, `FRESH_DB_MEDIA_RESTORE_MARKER`, check exit 0. Historical independent restore evidence is reusable **only if** it covers the exact future source/schema and current installed state; this marker alone does not certify recovery of the final 121-source synthetic union. No manual backup performed.

## Verified dependency graph (QA order, NOT forward version numbers)

```mermaid
flowchart TD
 R[87 historical registered files] --> C[110 original A00 QA-only candidates]
 C --> A1[Agent1 serial counterparty custody]
 C --> A3[Agent3 CASH original journal correction]
 C --> P1[Agent4 pharmacy claims]
 P1 --> P2[Handover]
 P2 --> P3[Partial release]
 P3 --> P4[Original customer return]
 P4 --> P5[Owner-authorized expiry]
 C --> G102[G10 original unadmitted 102]
 G102 --> G103[G10 103 atomic derivative]
 G103 --> G2F[Agent2 funded full return]
 G2F --> G2P[Agent2 positive-backed partial return]
```

**Important:** Agent 3 after G10 103 was the **tested sequence**, not proof of a hard SQL prerequisite. Preserve only verified hard source references in the eventual manifest. A00 must reserve forward-only numbers only after all authorized installation ledgers and source/role approvals agree. Numeric labels in existing legacy G10 candidate filenames confer no admission.

## Fresh rehearsal results

1. **Registered 87 + original ordered 110** disposable PG18 populated rehearsal: **PASS** with 197 synthetic entries, checksum verification, rollback, retry, transaction/advisory lock, negative legacy history, original invoice/stock/serial fingerprint and synthetic backup/replay. Command: `MIG_P0_DISPOSABLE_QA=YES MIG_P0_QA_BATCH=combined MIG_P0_QA_PORT=55698 node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs`. Original 87 registration unchanged. This is reused exact-source evidence from earlier today; not a live backup or multi-module UAT.
2. **Current A00 seven successor files + two unintegrated Agent 2 files + two G10 prerequisite files = 11 additional DDL scripts:** **11/11 PASS** in one new isolated PostgreSQL 18 overlay against the verified 87+110 synthetic schema; 87-entry ledger unchanged after final rollback; disposable DB cleaned. `MIG_P0_DISPOSABLE_QA=YES node overlay-current-a00-qa.mjs` in local scratch `/data/pos/agent6-mig-review-20261124`. Pin A00 `ce23d5ac`, script SHA256 `02ecb72ad5c65eed676c1e2a3ee84a0a697589077a50d234eeb3caa605d761ca`. Agent 2's two wrappers and original 103 were converted to explicitly hashed **QA-only atomic derivatives** in memory (strip sole top-level BEGIN/COMMIT). No original SQL edited.
3. Catalog after the complete 121-script QA composition: **16 validated added/modified foreign keys; 68 validated added/modified constraints; 9 initially deferred; 3 new physical tables all FORCE RLS; 5 new SECURITY DEFINER signatures; both newly introduced views are security_invoker; pharmacy claims view is also security_barrier.** Original applicable NOLOGIN/non-BYPASSRLS roles remain.
4. Overlapping function replacements to preserve by effective body, ownership, role ACL and trigger semantics: `g10_assert_exchange_allocation()` (4 replacements); `g16_pharmacy_location_guard()` (3); `pharmacy_g16_attribute_original_claim()` (3); `g16_apply_original_partial_return(...)` (2).
5. **P0 least-privilege finding (reproduced against current A00 seven):** `public.g16_adjust_original_cash_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text)` is SECURITY DEFINER owned by `ozzyl_owner`; its `PUBLIC EXECUTE` grant also gives `ozzyl_app`, billing poster and correction writer effective EXECUTE. Function body checks `session_user='ozzyl_app'`, authenticated OWNER, tenant and shift, so an actual unauthorized write exploit is **not proven**. Nevertheless this overbroad grant is incompatible with narrow SQL authority and blocks admission. **Agent 3 must correct the candidate or A00 approve a new forward-only ACL successor**, not rewrite installed history.
6. Minimal no-production ACL remedial proof on disposable schema **PASS**:
```sql
REVOKE ALL ON FUNCTION public.g16_adjust_original_cash_drawer(
  uuid,uuid,uuid,text,text,bigint,text,text,text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.g16_adjust_original_cash_drawer(
  uuid,uuid,uuid,text,text,bigint,text,text,text
) TO ozzyl_app;
```
   Verified `ozzyl_app EXECUTE=true`, `PUBLIC EXECUTE=false`, unrelated `ozzyl_g16_bill_poster=false` and `ozzyl_g16_correction_writer=false`; all QA-only and fully rolled back. This grants no new generic direct table DML and must still receive independent runtime/API authorization regression.
7. No populated business-case proof for the **entire** revised 121-union, no complete alternate-lineage 121 re-run, no final frozen-SHA independent acceptance. Schema composition PASS is **not** release GO.

## Precise A00 admission blockers

| ID | Severity | Action |
| --- | --- | --- |
| MIG6-01 | **P0** | Agent 3/A00 remove PUBLIC EXECUTE from CASH adjustment and test original owner path, cashier/foreign deny and historical drawer integrity |
| MIG6-02 | **P0** | A00/Agent 2 review pinned wrapper-free G10 103 and funded successor derivatives and actual ACTIVE G16 original exchange/serial/EMI money posting |
| MIG6-03 | **P0** | Agent 4/A00 preserve final pharmacy function bodies and effective grants, test claimed-lot supplier return/transfer/disposal/recall/expiry concurrency and original batch + COGS + refund |
| MIG6-04 | **P0** | Agent 1/A00 prove one-sided custody role/physical movement and historical pack loss/mixed return equivalence against #65/#37/#90 |
| MIG6-05 | **P0** | Operations/A00 collect read-only installed ledgers for **every** authorized installation and separately approve historical 087–092 alternative-lineage bridges, no guessed live state |
| MIG6-06 | **P0** | Agent 5 independently certify exact frozen A00 combined SHA with full affected original PostgreSQL/Fastify/Chrome/Android, security/RLS, money/stock/ledger and merchant hardware/operator evidence |
| MIG6-07 | **P0** | A00 verify scheduled paired encrypted DB/media recovery applicability to chosen actual installation+final schema, exact immutable checksums, release image and rollback/failback plan before any live change |

## Final A00 preflight

- Freeze and record exact main/A00/Agent SHA, source fingerprints and review approvals.
- Read every real installation's `schema_migrations` in explicit read-only transaction; reject unknown historical versions, checksums, gaps and absent canonical roles. Verify source bytes against installed hashes.
- Independently approve the ACL correction, function replacement signatures/bodies, SECURITY DEFINER ownership/search_path, safe default grants, permission denials, RLS/FORCE RLS, deferred triggers, FK and original immutable journals.
- Approve a unique **forward-only** number sequence centrally; historical 87 untouched; alternative installed lineages require distinct additive bridge, not replay/rename/alias.
- Rehearse on independent disposable PG18 with representative historical data: pending registered 15, approved successor migrations, original transaction writers, rollback, replay zero, checksum tamper, original ledger and financial/stock/serial parity. Independently certify equivalent alternate-lineage path where applicable.
- Read-only verify current scheduled encrypted DB+private-media R2 receipt and prior independent restore proof **against final migration plan**, including recovery/rollback. Missing or stale evidence -> HOLD live cutover, not development.
- Only A00 admits and deploys on final independent GO; no SQL numbering, production backup, R2 changes, live migrations or flags by Agent 6.

**Conclusion:** **REVIEW DELIVERED / ADMISSION HOLD**. Source-first work advanced; final approval stays with A00.
