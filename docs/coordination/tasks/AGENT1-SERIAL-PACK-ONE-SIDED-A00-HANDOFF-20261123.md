# Agent 1 — Serial / sealed pack one-sided G16 custody defect, QA-only successor

**Date:** 2026-11-23
**Repo:** `rahmatullahboss/ozzyl-billing-saas`
**Isolated task branch:** `task/agent1-g16-mus-physical-final-20261123`
**Based on:** A00 `4bc3a5cfc1c6bab08db1870962e630827858719f`; task predecessor `a3a323b69a7bf3dbb166f6d59089243c830d6646`
**Source-first canonical documents:** `AGENTS.md`, `OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md`, `A00-DIVERGENT-BRANCH-RECONCILIATION-20261123-BN.md`, `AGENT-1-MUS-G16-FULFILLMENT-HANDOFF-20261123.md`.

## Confirmed defect before change

The original PCS G16 Fastify transfer flow supports an independent source-only cashier and an independent destination-only cashier. The effective final SQL from candidate #106 `agent_d_g16_reverse_origin_custody_UNNUMBERED.sql` continued to run `g16_lock_active_branch` on both source and destination inside `g16_serial_apply_exact_transfer` for DISPATCH and RECEIVE. Thus serial and sealed-pack G16 inherited a **second hidden branch-grant requirement** even though outer Fastify G16 permission checks were one-sided.

This was reproduced on a clean working-tree source and disposable combined 110-candidate PostgreSQL 18 using `AGENT1_ONE_SIDED_SERIAL_QA=YES`: authenticated source-only cashier's **DISPATCH returned 403 `G16_SERIAL_TRANSFER_DENIED`** (expect 200), while the original both-grant control scenario ran 9/9 PASS.

## Source-first classification

| Mandate | Verification | Classification / still required |
|---|---|---|
| One-sided serial / sealed pack physical custody | **Real defect**, successor corrected, PG18/HTTP verified | `PARTIALLY_IMPLEMENTED` pending A00 migration/governance review |
| Agent A old whole-pack loss versus current #65 | Old functions `g16_sealed_pack_loss_proven` and changed sealed sale/transition triggers; #65 introduces `g16_whole_pack_loss_source`, receipt proof, canonical loss event and wider transfer guard | `IMPLEMENTED_BUT_QA_PENDING`; real current whole-carton loss/COGS and split denial PASS, exact historical old-versus-new parity review remains |
| Agent A old sealed+loose return versus #37/#90 | Historical full restore overlaps current `g16_restore_original_mixed_full_return`; #90 extends tracked partial and serial nonstock paths | `IMPLEMENTED_BUT_QA_PENDING`; now confirmed paid tracked mixed return, unhanded cancellation and direct full/partial BOX+loose PG18 acceptance on current 110 candidates (see 2026-11-24 addendum); exhaustive old-vs-new SQL semantics not proven |
| Agent D remote-origin / branch loss recovery | Existing final #106 current writer retained; combined cross-branch 10/10 and original G16 tests from prior checkpoint | `IMPLEMENTED_BUT_QA_PENDING` exact new-tip/merchant witness |
| Opening counts/cutover and 87->110 forward admission | Source exists; synthetic two-person shadow/activation was tested earlier | `EXTERNAL_EVIDENCE_BLOCKED`: actual shop counts/GRNs and signed admission unavailable |
| Scanner Web/Capacitor unit and atomic batch | Previous commit `a3a323b6`, source 327/327 and Chrome 3/3 | `IMPLEMENTED_BUT_QA_PENDING`: emulator and actual camera/USB/Bluetooth device |
| Agent 3 refund/COST and Agent 4 FEFO batch | Separate original financial and pharmacy writers | `CROSS_AGENT_DEPENDENCY`: final one-commit acceptance by owners required |

## New QA-only successor patch

Path: `sql/candidates/agent1_g16_one_sided_serial_custody_UNNUMBERED.sql`
SHA-256: `21b7764a05120c27cb80d0ea3a422804fd9b13e8c783b368931eb180a3107534`.

- Defines **only** a restricted `g16_assert_serial_counterparty_branch(uuid,uuid)` under the existing `ozzyl_g16_authority_reader` with pinned `search_path`, `SECURITY DEFINER`, no PUBLIC/app/executor grant, and a **bill-poster-only** EXECUTE grant. It locks the other active branch without granting the cashier stock or read permissions.
- Replaces the existing `g16_serial_apply_exact_transfer` body **without changing its signature, owner, original ACL, pinned search_path, security definer, original event/session/actor/epoch, exact serial, whole sealed root, loss, quarantine, or movement checks**. DISPATCH and RETURN_RECEIVE authorize the source-side cashier; RECEIVE authorizes the destination-side cashier; all counterpart locations must exist and be active, and their branches must remain active.
- This is a forward-only, **unnumbered, NOT_ADMITTED** compatibility proposal for **after** the existing 110 A00 candidates. It was **not** added to the current 110-manifest, numbered, registered, applied to a merchant database or deployed. A00 must own source review, SHA manifest admission, collision-free numbering and live preflight.
- No competing ledger, direct location/stock DML, invoice/COGS rewrite, new table or alternate billing authority.

## Real tests executed, not inherited claims

Disposable `postgres:18`, isolated private loopback `127.0.0.1:55686/g16qa`, container `ozzyl-agent1-parity-final-55686`. Initial source from original 87 checksum-locked migrations; **110/110 proposed SQL** applied in canonical order to the *disposable* DB, `schema_migrations` stayed **87**. Only then was the new successor applied once from its final source via `docker exec -i ozzyl-agent1-parity-final-55686 psql -v ON_ERROR_STOP=1 -U postgres -d g16qa < sql/candidates/agent1_g16_one_sided_serial_custody_UNNUMBERED.sql` — **PASS**.

| Scope | Exact test command / flag | Result |
|---|---|---|
| Current combined proposed schema | `A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55686 node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts` | **110/110 PASS; registered 87 unchanged** |
| Actual authenticated original serial GRN, source-only DISPATCH, destination-only RECEIVE, denied revoked acting grant, denied inactive destination, replay, reverse transit, quarantine and serial loss | `AGENT1_ONE_SIDED_SERIAL_QA=YES G16_QA_PORT=55686 node --import tsx scripts/agent-b-g16-exact-transfer-pg18-qa.ts` | **9/9 PASS** |
| Actual sealed carton/box/loose original GRN, returned cost, damaged no-restock, mixed same-line intact/damaged, whole-carton transit loss, rejected split-carton, cashier one-sided dispatch/receipt and replay, supplier original return | `A00_COMBINED_DISPOSABLE_QA=YES AGENT_C_SPECIAL_LOSS_WAC_QA=YES AGENT1_PACK_ONE_SIDED_QA=YES G16_QA_PORT=55686 node --import tsx scripts/agent-c-g16-packed-refund-cost-http-qa.ts` | **6/6 PASS** |
| Direct table DML forgery, FORCE-RLS and restricted pack ACL | `G16_QA_PORT=55686 node scripts/sec-p0-pack-dml-pg18-qa.mjs` | **PASS** |
| Original paid/unhanded credit and payout, no duplicate physical restock | `A00_COMBINED_DISPOSABLE_QA=YES A00_FINAL_COMBINED_QA=YES G16_QA_PORT=55685 node --import tsx scripts/a00-g16-paid-unhanded-return-http-qa.ts` | **6/6 PASS** on separate 110+successor disposable DB |
| Original full/partial handover return, exact COGS, duplicate/replay, cross-tenant negative | `A00_COMBINED_DISPOSABLE_QA=YES A00_FINAL_COMBINED_QA=YES G16_QA_PORT=55685 node --import tsx scripts/a00-g16-full-tracked-return-http-qa.ts` | **5/5 PASS** on separate 110+successor disposable DB |
| TypeScript | `npm run typecheck` | **PASS** |
| Working-tree whitespace/diff | `git diff --check` | **PASS** |

In every Node PG18 test command above, `DATABASE_URL`, `DATABASE_OWNER_URL`, `G16_DATABASE_URL`, `CASH_REFUND_DATABASE_URL`, `PGHOST`, `PGPORT` and `PGDATABASE` were deliberately unset. No real customer / merchant data was involved.

The **negative baseline** was captured before applying the successor: same one-sided serial script failed with authenticated **403 `G16_SERIAL_TRANSFER_DENIED`**, while the old both-grant test passed. Final fresh-disposable acceptance then passed. The new optional test flags do not change ordinary test behavior.

## Continuation 2026-11-24 — A00 110-candidate historical source reconciliation

Fresh `git fetch --prune origin` verified integration A00
`823af422bc0fad9b5ed0d98589b4069173590386`, ahead of the original
`4bc3a5cfc1c6` checkpoint by **one** source commit: `src/app.ts`
now uses `effectiveLines[i].serialNumbers` rather than the unexpanded
request body when posting a mixed-bundle line. This is **already owned by A00**;
Agent 1 did not duplicate that fix or claim its isolated QA branch is identical
to the new full integration tip.

Source-first comparison against
`origin/task/agent1-g16-one-sided-custody-20261123` established that
branch is an **ancestor** of A00 and its ordinary PCS source-only/destination-only
Fastify transfer changes already exist in canonical
`src/branch/g16-transfers.ts`. **DO NOT remerge these changes.**
The independent serial/pack SQL authority gap documented above still remains
separate from the already-integrated Fastify code.

The prior historical Agent A functional tests were retained in
`scripts/agent-a-sealed-sales-pg18-qa.ts`; their specific whole-pack
and tracked mixed-return scenarios now have **fresh original-HTTP evidence
against the current 110-candidate proposal**:

| Independent fresh disposable PostgreSQL 18 | Actual test | Result |
|---|---|---|
| `127.0.0.1:55694/g16qa` | First install current manifest's 110 QA-only candidates; then `A00_SEALED_TRANSFER_QA=YES A00_SEALED_TRANSFER_ONLY_QA=YES AGENT_B_WHOLE_PACK_LOSS_QA=YES G16_QA_PORT=55694 node --import tsx scripts/agent-a-sealed-sales-pg18-qa.ts` | **3/3 PASS**: original whole sealed CARTON and BOX transit loss, partial/split denial, cashier loss denial, same-key replay, immutable pack loss identity, historical snapshots, unaffected sibling open/repack, zero phantom money |
| `127.0.0.1:55695/g16qa` | First install 110; then `A00_IMMEDIATE_DAMAGED_ONLY_QA=YES AGENT_A_TRACKED_MIXED_PACK_QA=YES AGENT_A_TRACKED_MIXED_PAID_QA=YES G16_QA_PORT=55695 node --import tsx scripts/agent-a-sealed-sales-pg18-qa.ts` | **4/4 PASS**: original paid same-line mixed 2 received BOXes (one intact, one damaged), 1 unhanded BOX released, 600 minor credit/refund with exact original payment allocation and 200 minor known restored COGS, seven invalid partitions unchanged, duplicate/replay denial, exact nonstock custody |
| `127.0.0.1:55693/g16qa` (prior isolated proof) | `AGENT1_TRACKED_MIXED_PACK_QA=YES AGENT1_FULL_MIXED_PACK_QA=YES AGENT1_SEQUENTIAL_PACK_RETURN_QA=YES` in existing Agent C authentic Fastify suite | **13/13 PASS**: repeated returns, original paid/unhanded sealed cancellation, direct full return of BOX+loose, damaged-only preservation, stock/COGS exact |

Each database had its original 87 numbered migrations unchanged. These
positive/negative scenarios use the *existing* canonical #65 whole-pack
loss and #37/#90 original mixed return paths, not a legacy SQL overlay.
They materially reduce the historical compatibility review risk, but
**are not exhaustive behavioral equivalence proof for every old divergent
function signature, trigger, or transaction ordering**. Remaining
historical parity risks must not be silently certified.

**No added feature SQL or source mutation in this continuation.** The
pharmacy writer remains owned by Agent 4: current #106
`g16_pharmacy_apply_exact_transfer` still calls
`g16_lock_active_branch` on **both endpoints** in the DISPATCH/RECEIVE
path, unlike the canonical one-sided ordinary PCS path. This is
`IMPLEMENTED_BUT_QA_PENDING / GENUINE AUTHORIZATION DISCREPANCY`,
not permission for Agent 1 to alter Agent 4's batch/FEFO writer.
For A00 admission, Agent 4 must produce a clean post-110 independent
source-only/destination-only whole-lot POST/receipt regression covering
recalled/expired/reverse transit and active counterparty branch denial,
or explicitly keep pharmacy release on HOLD.

A00 alone should reconcile whether to admit the Agent 1 one-sided serial
successor and the separately owned pharmacy correction, subject to exact
combined-tip security review, versioned forward-only migration and
independent QA. No live production data or app/Android hardware tested
in this continuation.

### Remaining P0 / cross-agent follow-up

1. **A00** needs to review the new unnumbered successor, its restricted definer and effective function body against #65/#106, update the QA manifest only with approval, independently verify exact final tip and assign forward-only production migration only after actual ledger inspection. Do **not** add this file blindly or deploy it.
2. **Agent 4:** `g16_pharmacy_apply_exact_transfer` in existing #106 still performs a two-sided branch permission check for DISPATCH/RECEIVE. This task did **not** silently modify the pharmacy writer; Agent 4 must source-reconcile its newest FEFO/whole-lot authority before an analogous fix.
3. **Agent 2 + Agent 3:** full active serial/warranty and one-transaction original money/COGS settlement are independent release gates. No new money writer was introduced.
4. **Historical parity:** current #65 whole-pack loss, mixed immediate refund and original PCS cancellation have positive/negative real PG proof, but **full old-vs-new historical semantics for every tracked sealed partial return, paid/unhanded pack cancellation and cross-branch returned original serial group remain HOLD**.
5. Merchant physical counts/original GRN cutover, actual hardware camera/USB/BT, original production data migration history, independent final SHA certification and approved release remain required. **NO V2 DEFERRAL.**

## Independent 2026-11-24 source-first acceptance — current A00 and both Agent 1 branches

**Current checked GitHub heads before testing:** `main=24c48d494febcead61702c797c086e1fa6accb2c`, A00 `integration/a00-final-complete-20261122=b740d555d9bb59590420d12a2344160416065fb3`, physical-final task `bcbad19e2151ed15125f38d3d2eecba0d4a738c5`, GPT6 stock/scanner task `1895ea4db35a4b582282dd4f213eecc02d613165`. Read `AGENTS.md`, master tracker and A00 divergent-reconciliation again. No existing migrated SQL, `main`, A00 integration or production environment was modified.

### Effective source/SQL comparison

- A00 and this physical-final branch share exact Git blobs for `src/branch/g16-transfers.ts` (`44ef75e77d26039ae839e66ad4a7c0c7d5f436cf`), existing `web/main.tsx` (`f77d4af02768df05953faf6d153539c89695d3a2`), `web/retail/native-scanner-cart.ts` (`0464d346031773cebfb10337e74137b256bc7012`), and canonical #106 SQL (`db1396ef8b0d08afb93fb054cf5d8314ac583d23`). The existing atomic Web/Android scanner and ordinary PCS transfer writer are **already integrated**; **DO NOT remerge/rebuild**.
- The narrow serial/pack successor `agent1_g16_one_sided_serial_custody_UNNUMBERED.sql` (Git blob `7bfb2e7e86edfbe09091331d1eb35246097c07b0`, on this task branch only) is **not** in A00. Its `g16_serial_apply_exact_transfer` has exactly the same signature, `SECURITY DEFINER`, owner `ozzyl_g16_bill_poster` and pinned search path as current #106. From the `damagedShortageRootIds` check through the end of the original serial/pack/whole-loss posting function, all **4,661 source characters are identical**; only the pre-posting branch permission logic is modified. The successor does **not** redefine pharmacy, invoice, COGS or any other writer.
- The new helper `g16_assert_serial_counterparty_branch(uuid,uuid)` is owned by restricted `ozzyl_g16_authority_reader`, `SECURITY DEFINER`, pinned `pg_catalog,public` search path. Querying real PG18 privileges: `has_function_privilege('ozzyl_app',...,'EXECUTE')=false`, `has_function_privilege('g16_writer',...,'EXECUTE')=false`, `has_function_privilege('ozzyl_g16_bill_poster',...,'EXECUTE')=true`; no cashier destination/source membership added by the helper. The active counterparty *branch* is checked, without granting the actor counterparty stock permissions.
- Historical Agent A whole-loss SQL blob `8b32e85027d89d28f5502ce98d899ade976d7dd4` defines four routines including old `g16_sealed_pack_loss_proven`; A00 #65 blob `e431da35d59b9a17d3e15ca7ee44a57c44015362` defines nine successor routines, including `g16_whole_pack_loss_source`, receipt proof, exact roots, loss event and event guard. The old helper is **not referenced** by current source; verify current behavior rather than restoring legacy SQL.
- Historical sealed/loose returns blob `efcd25a2e8e1b48e3757dc98def7c82c0b328359` defines original full tracked return and serial guards. A00 #37 `58c9a666f5fb997eff27b0465e5646e09b9e4d62` and #90 `c2e76340ce619c043cd97ca668831a12af0c4808` retain/extend original full return plus partial mixed/serial-nonstock functions; old-vs-new SQL bodies are not byte-identical. Behavioral regression below verifies the named scenarios, **not exhaustive equivalence of every old trigger/transaction ordering**.

### Real PostgreSQL 18 / original authenticated Fastify observations

New disposable PostgreSQL 18 container `ozzyl-agent1-one-sided-baseline-20261124`, loopback-only `127.0.0.1:55734/g16qa`. Original 87 checksum-locked migrations and SHA256-pinned 110 QA-only candidates installed in order: `COMBINED_SCHEMA_QA_PASS 110 candidates; 87 unchanged; no admission`. The unnumbered one-sided successor was applied **only to this disposable DB**. Each original HTTP test used synthetic separately-scoped shop, user, serial, stock and invoice fixtures.

| Test / direct observation | Verified result |
| --- | --- |
| `AGENT1_ONE_SIDED_SERIAL_QA=YES ... scripts/agent-b-g16-exact-transfer-pg18-qa.ts` after successor | **9/9 PASS**: genuine source-only DISPATCH without destination membership, destination-only RECEIVE without source membership, acting grant revoked/inactive counterparty denied, exact serial GRN, original stock/transit and location conservation, replay, reverse receipt, no sale in transit, quarantine/loss |
| `AGENT_C_SPECIAL_LOSS_WAC_QA=YES AGENT1_PACK_ONE_SIDED_QA=YES ... scripts/agent-c-g16-packed-refund-cost-http-qa.ts` | **6/6 PASS**: sealed carton/BOX/loose original GRN, intact/damaged return, real WAC/COGS provenance, whole-carton loss and supplier return |
| `AGENT1_TRACKED_MIXED_PACK_QA=YES AGENT1_FULL_MIXED_PACK_QA=YES AGENT1_SEQUENTIAL_PACK_RETURN_QA=YES ... scripts/agent-c-g16-packed-refund-cost-http-qa.ts` | **13/13 PASS**: original tracked prepaid/unpaid sealed cancellation, two-stage return, direct full/partial BOX+loose, correct physical restoration versus reserved release, damaged nonstock, exact refund/COGS, race/replay and wrong-origin rejection |
| `A00_SEALED_TRANSFER_QA=YES A00_SEALED_TRANSFER_ONLY_QA=YES AGENT_B_WHOLE_PACK_LOSS_QA=YES ... scripts/agent-a-sealed-sales-pg18-qa.ts` | **3/3 PASS**: original whole CARTON/BOX loss, split denial, historical receipt/snapshot, same-key replay, no phantom money |
| `A00_COMBINED_DISPOSABLE_QA=YES AGENT_D_HISTORICAL_TRANSFER_QA=YES AGENT_D_HISTORICAL_PROCUREMENT_QA=YES AGENT_D_HISTORICAL_QUARANTINE_QA=YES AGENT_D_HISTORICAL_COUNT_LOSS_QA=YES AGENT_D_HISTORICAL_CUSTOMER_RETURN_QA=YES ... scripts/agent-d-opening-http-pg18-qa.ts` | **10/10 PASS**, nested original historical opening, witnessed two-person counts, source GRN, reservations/handovers, partial transfers, no duplicate stock or checkpoint, wrong actor/tenant denial |
| `AGENT_D_CROSS_BRANCH_QA=YES A00_FINAL_COMBINED_QA=YES ... scripts/agent-d-cross-branch-order-http-qa.ts` | **5/5 base + five opt-in group PASS**: branch issue/collection/return attribution, cross-branch physical reservation/handover, partial return, expiry, split lines, remote pickup, concurrency and exact COGS |
| `node --import tsx --test tests/native-scanner-batch.test.ts tests/mus-a00-scanner-units.test.ts` | **11/11 PASS** on scanner source identical to current A00; Web/Android server quote and native mixed scanner atomicity preserved |
| `G16_QA_PORT=55734 node scripts/sec-p0-pack-dml-pg18-qa.mjs` | **PASS** FORCE RLS and no direct app INSERT/UPDATE/DELETE on protected serial/pack membership; fake GRN, sealed pack and membership denied |

**Independent baseline 403 reproduced:** Immediately after first successful patched run, on the same disposable PostgreSQL instance the *canonical #106 serial function body* was restored. Reapplying full #106 stopped later at an already-existing unrelated non-replaceable function; the serial body had already been replaced and was verified by introspection to have **no call** to the one-sided successor helper. The retained unused helper allowed the existing test's prerequisite check to execute (a fresh 110-only DB initially stopped at that prerequisite without reaching DISPATCH). Authenticated source-only DISPATCH then demonstrably failed at `403 G16_SERIAL_TRANSFER_DENIED` when the test expected 200, after four preceding PG/HTTP positive groups. Finally the helper was dropped **only inside this temporary QA DB**, the complete unnumbered successor reapplied, and the same 9/9 scenario suite passed again. This is an actual authenticated behavior A/B check, not inferred from text or mock. No production schema or ledger was touched.

### Remaining coordination / release holds

**Only outstanding Agent 1 software SQL gap:** the existing **QA-only** one-sided serial/pack successor on this branch, pending A00 controlled review/admission. Current #65 whole-pack and #37/#90 mixed return have the above original PG/Fastify acceptance for named scenarios; no new legacy function/second stock ledger is justified. The GPT6 branch has a separate 50-line cart UX guard not incorporated into current A00; assess it selectively without replacing the already-integrated atomic native scanner. Any pharmacy exact transfer side-authorization gap remains **Agent 4** property.

**EXTERNAL_HOLD:** actual merchant original opening balances/GRNs and independent witnessed count, real branch users, physical camera/scale/USB/Bluetooth print/cut, signed Android release, all-installation migration histories/numbered forward-only admission, independent exact combined SHA/security/restore certification, Agent 2 ACTIVE warranty/exchange and Agent 3 money/COGS and Agent 4 pharmacy return completion. Earlier isolated Android emulator **9/9** and Android→Fastify+PG18 **2/2** acceptance belongs to separately documented Agent1 GPT6 evidence; **no physical device was tested or certified here**.

**No main merge, deploy, migration registration, new stock/money writer or prod flag activation.** A00 must selectively adopt the existing SQL successor only after review; do not blindly remerge the Agent 1 branch or old Agent A/D sources.

**Disposition:** isolated QA-only branch handoff to A00; never direct merge into `main`, live production migration, flag enablement or deployment.
