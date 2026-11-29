# A2 — Independent SQL admission verdict (2026-11-29)

**HOLD / NOT ADMITTED.** No A1 branch edits, historical SQL rewrite, production SQL, CI, provider activity, or self-approval.

## Exact candidate
- Repository: rahmatullahboss/ozzyl-billing-saas.
- A1 branch: codex/a1-final-pg-migration-20261129; exact reviewed SHA: `f32859225c82836322a7d5e5c4135e95ad88630e`.
- Main base: `41c318ade4f84894dd54f41f8f8e325c68b3e2ba`.
- Pinned 232-entry manifest SHA256: `750411e0bb80665cb8487f9f6260046ff8db6472f0eb1e748f9a021888ceabc6`.
- Provisional migration 246 source SHA256: `69c10cd1389bad252e16823c47bf552e3cc5904f3c7f7746b670c5635e8571b3`.
- A1 production-copy QA script SHA256: `618cd160762fde8c514fee5b314dc914dbab7d6c370aa3b9ba7808af885d8746`.
- A1 diff relative to Main changes only handoff documentation and a QA script; no SQL, application source, or canonical manifest/registry changes.

## Independent QA on exact A1 SHA

1. All 87 registered plus 145 provisional SQL were independently SHA256-checked raw (232/232) and staged (232/232), including six explicitly stripped BEGIN/COMMIT source wrappers at proposed 226, 227, 228, 232, 233, 235. Contiguous 102–246 numbering, unique source paths/names, and 1–232 manifest order PASS.
2. A2 disposable PG18 canonical harness in `scripts/a2-independent-sql-232-pg18-qa.mjs` independently achieved: original 87 applied, 231 prefix, injected 246 failure with atomic rollback to 231, successful 232, replay 0 newly applied/232 skipped, 87 checksums retained, tampered checksum denied, `pg_dump`/`pg_restore` readback 232, disposable Docker cleanup PASS.
3. Effective `pg_get_functiondef(g11_campaign_insert_owner)` returns INVOKER and scoped owner membership; marketing writer raw `shops`/`memberships` SELECT denied SQLSTATE 42501; scoped view accessible but empty without shop context; `ozzyl_app` does not inherit marketing role. Granting SELECT(id) on shops in a disposable transaction then re-running 246 left **both table and column SELECT denied**; transaction rolled back. No confirmed residual ACL vulnerability.
4. All 15 dispatcher-readable relations have ENABLE + FORCE RLS. Five installed marketing/SMS activation defaults were checked. Effective G16 refund guard requires original G10 pairing and physical cash evidence. No external SMS provider used.
5. Separately executed 27 actual authenticated G11/Fastify cases on exact A1 SHA with 232 SQL ledger: PASS; invoice/payment/stock compatibility, coupon/RLS, local Mailpit and PG18 cleanup. Not full-V1 acceptance.
6. A1's real-production-read-only-copy 72→232, original 103-table parity and 160-step atomic rollback receipts were reconciled against script diff, checksum and handoff. They were **not independently rerun using actual production data**. A2 cannot present them as independent proof.

## Source/line findings

| Area | File:line | Verdict |
|---|---|---|
| Main migrations | `src/migration-manifest.ts`; `docs/coordination/tasks/A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json` | PASS exact proposed identities; `ADMISSION_HOLD`, `productionSqlAuthorized:false` |
| Original refund selector | `sql/candidates/agent6_g16_manual_partial_refund_select_successor_UNNUMBERED.sql:25` (236) | PASS effective-writer identification; HOLD exhaustive source/method negative business tests |
| Refund deferred guard | `sql/candidates/agent6_g16_post_funding_refund_guard_forward_successor_UNNUMBERED.sql:25` (234) | PASS actual guard readback; HOLD exhaustive financial exception proof |
| Sealed/loose original full-return function | `sql/candidates/serial_p0_canonical_mixed_returns_UNNUMBERED.sql:480` (138) | PASS last writer catalogued; HOLD semantic exception matrix |
| Serial exact partial constraints | `sql/candidates/agent_a_tracked_mixed_pack_return_UNNUMBERED.sql:758-782` (191) | PASS installed structural constraints; HOLD identity/duplicate/partition negatives |
| COGS movement | `sql/candidates/agent_c_g16_pharmacy_damaged_supplier_return_UNNUMBERED.sql:412` (202) | PASS last writer catalogued; HOLD absent-cost and joint-salvage reconciliation |
| Restricted role / scoped owner ACL | `sql/100_pos_sms_restricted_roles.sql:7-42,88-111`; `sql/review/a00_g11_marketing_scoped_owner_acl_UNNUMBERED.sql:6-18,26-52` | PASS actual privilege negative tests and INVOKER |
| SMS and marketing default OFF | `sql/099_pos_transactional_sms.sql:5-27`; `sql/candidates/agent09m_g11_marketing_campaigns.sql:49-55`; `sql/candidates/agent09m_g11_verified_marketing_m4.sql:14`; `sql/candidates/agent09m_g11_campaign_completion_m5.sql:8` | PASS |
| Production-copy evidence | `scripts/a00-production-copy-offline-232.sh:103-187`; `docs/coordination/tasks/A1-FINAL-PG232-ADMISSION-HANDOFF-20261129.md` | Previous evidence reconciled; A2 independently ran disposable rollback/replay/restore, not actual production-copy transfer |

## Seven alternative SQL semantic dispositions remain OPEN

The reviewed forward packet excludes these unnumbered alternatives: `a00_sealed_loose_return_compat_UNNUMBERED.sql`, `agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql`, `serial_p0_g16_exact_partial_return_UNNUMBERED.sql`, `serial_p0_g16_nonstock_disposition_UNNUMBERED.sql`, `serial_p0_joint_nonstock_disposition_UNNUMBERED.sql`, `serial_p0_joint_partial_nonstock_UNNUMBERED.sql`, `serial_p0_sealed_sale_custody_UNNUMBERED.sql` (all under `sql/candidates/`).

Independent effective catalog check found four excluded legacy function names and three excluded legacy trigger names absent; absence alone is NOT a defect or semantic-equivalence certificate. Required proof: final exact-SHA actual business row and ledger readback under foreign/wrong original, duplicate serial, incomplete partial/mixed partition, original sealed membership edge, absent original GRN/COGS cost, replay and rollback conditions. Each must be explicitly classified as equivalent, safely superseded or a reproduced defect. A reproduced defect requires a separately numbered additive successor; never silently append excluded SQL or mutate the 87 historical files.

## Admission and rollback

A00 must independently accept seven business-equivalence decisions, complete whole-V1 independent functional/security gates, revalidate each applicable installed migration lineage and current live ledger, reserve/approve proposed numbers, confirm existing scheduled encrypted DB+private-media recovery evidence and owner/hardware/operator gates. Precommit failure must abort the single advisory-locked transaction with original ledger/data unchanged. Postcommit money/stock corrections require ledger-safe forward repair or reconciled backup restore, never blind DOWN or migration-ledger rewrite.

**Final A2 verdict: HOLD.** Scoped independent tests PASS; no confirmed new SQL defect. Current proof does not authorize production migration, deployment, marketing provider activation, or owner admission.
