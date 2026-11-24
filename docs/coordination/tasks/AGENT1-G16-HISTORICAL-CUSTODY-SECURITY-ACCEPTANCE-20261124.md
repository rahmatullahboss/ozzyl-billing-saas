# Agent 1 — G16 original pack/serial historical semantics, custody security and stock/COGS acceptance

**Date:** 2026-11-24  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Canonical reviewed A00:** `ce23d5ac8e71bb4dd02ced0e4c7d33fc68f165be`  
**Isolated evidence branch:** `task/agent1-g16-historical-security-20261124-gpt6`  
**Status:** **focused original-source disposable PG18 QA PASS; SQL NOT_ADMITTED; merchant/security/release HOLD**.

## Source-first reconciliation — no duplicated implementation

Read `AGENTS.md`, the Master Completion Tracker, `A00-DIVERGENT-BRANCH-RECONCILIATION-20261123-BN.md`, current Agent 1 one-sided and tracked-mixed handoffs, engineering/tenancy/runbook and risk-based QA rules. Fetched remote refs before deriving this clean branch directly from `origin/integration/a00-final-complete-20261122@ce23d5ac`; left the concurrently dirty A00 worktree and other agents' branches untouched.

| Requirement | Actual canonical source | Classification |
| --- | --- | --- |
| Existing original PCS transfer and Web/Capacitor scanner | `src/branch/g16-transfers.ts`, `web/retail/native-scanner-cart.ts` and shared original routes; already integrated into A00 | **ALREADY_IMPLEMENTED_AND_INTEGRATED**; no source rewrite |
| One-sided serial/pack authority | `sql/candidates/agent1_g16_one_sided_serial_custody_UNNUMBERED.sql` staged in A00 by `08544459`; SHA256 `21b7764a05120c27cb80d0ea3a422804fd9b13e8c783b368931eb180a3107534` | **IMPLEMENTED_BUT_QA_ONLY**; post-110 successor NOT_ADMITTED |
| Original whole sealed CARTON/BOX loss | Canonical #65 `serial_p0_whole_pack_transfer_loss_UNNUMBERED.sql` replaces older Agent A `agent_a_whole_pack_transfer_loss_UNNUMBERED.sql` | **CURRENT_SEMANTICS_QA_PROVED**, not old SQL byte parity |
| Original mixed sealed+loose full/partial tracked returns | Canonical #37 `serial_p0_canonical_mixed_returns_UNNUMBERED.sql` and #90 `agent_a_tracked_mixed_pack_return_UNNUMBERED.sql`; existing original refund/order repositories | **CURRENT_SEMANTICS_QA_PROVED**, no legacy overlay |
| D-89 historical/origin custody | Later original #106 `agent_d_g16_reverse_origin_custody_UNNUMBERED.sql` plus `scripts/agent-d-opening-http-pg18-qa.ts` | **CURRENT_SEMANTICS_QA_PROVED** in synthetic data; merchant cutover not certified |
| Original refund/COGS and stock authority | Existing original refund, WAC/COGS, location stock and immutable serial/pack transaction writers | **REUSED**, no second stock or cost writer |

The older Agent A whole-loss helper `g16_sealed_pack_loss_proven` proves a root was in an original RECEIVE/LOSS lane and fully listed. The newer #65 uses `g16_whole_pack_loss_source`, `g16_whole_pack_loss_receipt_proven` and `g16_record_whole_pack_loss`, adding explicit source-location, immutable receipt, original member/container and actor/event proofs. The older whole-loss SQL has 4 function definitions; current #65 has 9, including updated sealed-transition guards and original serial transfer interlock. They are **not interchangeable**. For returns, current #37 restores exact handed-over sealed+loose groups; #90 maintains cumulative original `prior_qty`, `prior_received`, `prior_credit` and damaged/nonstock distinctions. Only the observable cases below were certified; comprehensive behavior-equivalence of every historic discarded function, trigger ordering or hypothetical data state is **not** claimed.

## Executed fresh PostgreSQL 18 acceptance on exact checked source

Created `postgres:18` disposable `g16qa` at loopback `127.0.0.1:55782` (container `agent1-g16-20261124-55782`). Environment variables for non-QA DB URLs were explicitly unset. Applied canonical **110/110** ordered SHA-pinned **QA-only/NOT_ADMITTED** candidates successfully; the original **87 registered migrations** were unchanged. Then installed the already-staged, unnumbered one-sided serial successor **only into this disposable database**. No `schema_migrations` enrollment or production write.

| Original authenticated Fastify + PostgreSQL 18 scope | Direct result |
| --- | --- |
| `AGENT1_ONE_SIDED_SERIAL_QA=YES` with `agent-b-g16-exact-transfer-pg18-qa.ts` | **9/9 PASS**: original GRN, source-only DISPATCH, destination-only RECEIVE, unauthorized acting branch and inactive counterpart rejection, replay, reverse transit, original origin, quarantine/loss and no in-transit sale |
| `AGENT1_TRACKED_MIXED_PACK_QA=YES AGENT1_FULL_MIXED_PACK_QA=YES AGENT1_SEQUENTIAL_PACK_RETURN_QA=YES` with `agent-c-g16-packed-refund-cost-http-qa.ts` | **13/13 PASS**: original paid/unpaid, handed/unhanded, intact/damaged BOX, loose serial, full/partial and sequential returns, stale prior-credit and replay fences, actual stock/WAC/COGS and monetary conservation |
| `A00_SEALED_TRANSFER_QA=YES A00_SEALED_TRANSFER_ONLY_QA=YES AGENT_B_WHOLE_PACK_LOSS_QA=YES` with `agent-a-sealed-sales-pg18-qa.ts` | **3/3 PASS**: exact original CARTON/BOX whole loss, no partial-root loss, immutable historical receipt/snapshot, unchanged sibling pack, no phantom cash |
| `AGENT_C_SPECIAL_LOSS_WAC_QA=YES AGENT1_PACK_ONE_SIDED_QA=YES` with `agent-c-g16-packed-refund-cost-http-qa.ts` | **6/6 PASS**: original carton/box/loose WAC refund, damaged nonstock, mixed same-line restored cost, exact serial/carton transit loss and supplier return |
| `AGENT_D_HISTORICAL_TRANSFER_QA=YES AGENT_D_HISTORICAL_PROCUREMENT_QA=YES AGENT_D_HISTORICAL_QUARANTINE_QA=YES AGENT_D_HISTORICAL_COUNT_LOSS_QA=YES AGENT_D_HISTORICAL_CUSTOMER_RETURN_QA=YES` with `agent-d-opening-http-pg18-qa.ts` | **10/10 PASS**: synthetic two-person source counts, shadow/activation fencing, historic transfer, tamper rejection, original source receipt and stock/reservation preservation |
| `sec-p0-pack-dml-pg18-qa.mjs` | **PASS**: 3 metadata tables FORCE-RLS, direct `ozzyl_app` INSERT denied for fabricated GRN, sealed container and serial membership |
| `node --test tests/sec-p0-serial-pack-acl.test.mjs` | **3/3 PASS**: source ACL/FORCE-RLS and restricted pack executor |

**Historical physical-money invariants observed:** original sealed purchase GRN creates 13 pieces / 1,300 minor known asset in the original cost scenario; sale of carton 4 + box 2 + loose 1 leaves 6 pieces / 600 minor asset; legitimate intact refunds restore 13 / 1,300. A fully damaged original BOX never increases physical asset or reverses cost. Two sequential returns of original handed-over BOXes restore exact disjoint serial members and cost only once; stale credit versions, wrong serial/group, duplicate receipt, split carton and same-key concurrent replay do not fabricate additional stock or refund. Original location+transit custody balances and origin identity were verified in the separate exact transfer scenario. No replacement movement/valuation table or duplicate writer was added.

## Agent 6 — SQL admission handoff (unapproved)

- The **110** existing candidate manifest and **87** historical registered migrations were not edited. The extra Agent 1 SQL remains `UNNUMBERED`, SHA256 `21b7764a05120c27cb80d0ea3a422804fd9b13e8c783b368931eb180a3107534`, staged **after** #110 for QA only. It replaces the exact prior `g16_serial_apply_exact_transfer` body while preserving its signature, restricted owner and search path; new `g16_assert_serial_counterparty_branch(uuid,uuid)` is SECURITY DEFINER under `ozzyl_g16_authority_reader`, only `ozzyl_g16_bill_poster` receives EXECUTE. Existing tests verify `ozzyl_app` and general G16 executor cannot invoke this helper.
- Independently recheck exact final SQL function bodies/owner/grants, dependency sequence with Agent 4 pharmacy and Agent 3 finance candidates, no app/public EXECUTE and no direct stock/COGS table DML. Inspect **actual installed migration ledgers and checksums across all applicable installations read-only**, then plan collision-free forward-only numbering/compatibility bridges and replay; never renumber/rewrite the original 87 or infer that this disposable test grants admission.
- Do not activate G16, commit a numbered migration or alter any live installation until independent approval and existing automatic DB+media recovery checks are valid.

## Agent 5 — independent acceptance handoff

- Independently fetch the final A00 + all admitted agent source tips and run the relevant **fresh exact-SHA** scoped real PG18, authenticated role/tenant/branch negative HTTP, RLS/ACL, rollback, idempotency, conservation and report-COGS probes. Reuse the above commands/flags on a dedicated disposable g16qa; do not count this Agent 1 self-QA as Agent 5 approval.
- Include original source-only DISPATCH/destination-only RECEIVE, owner/cashier/foreign-shop/expired-or-revoked grants, inactive counterpart, exact original serial and whole-root conservation; original mixed tracked full/partial/sequential returns with paid/unhanded credit, wrong source and damaged nonstock.
- Independently certify real physical merchant opening/GRN and operator branch-role permissions, real Android camera/scanner/USB/Bluetooth/print, device and installation security. This synthetic QA does **not** certify those external acts.

## Final disposition

**Agent 1 scoped original-source QA: PASS for tested scenarios; NO FEATURE REIMPLEMENTATION REQUIRED.**

**A00/Version 1: HOLD.** Old-versus-new complete theoretical SQL equivalence is not proved; independent final combined-tip approval, actual original merchant stock counts/opening/authorization, Android hardware, installation-specific migration admission/recovery, and other agents' ACTIVE G16 warranty/finance/pharmacy posting remain unresolved. This is an evidence handoff, not authority to deploy, merge bulk A00 into `main`, or defer unfinished V1 functionality.
