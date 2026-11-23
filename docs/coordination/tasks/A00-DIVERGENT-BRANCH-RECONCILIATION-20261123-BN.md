# A00 — Divergent branch and source-equivalence reconciliation (2026-11-23)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Base integrated source:** `e160bbb2cfe4496c69ec93be5c11067e67c6bac0` (110 QA-only SQL candidates).  
**Latest main documentation source at reconciliation:** `06f8d22fefdbfb8193ed7bbd11f0b832b983ec59`.  
**Safe no-tree-change ancestry reconciliation:** `33cbf8c5c3a50255335ef5a239959724c4985518`.  
**Authority:** `OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md`.

## Completed safe main → A00 ancestry merge

Previous `main` was 2 commits ahead of the common ancestor, and A00 integration was 928 ahead / 2 behind. The two main-only commits `da95ce24` and `06f8d22f` update only the following documentation paths:

1. `A00-AGENTS1-5-COMBINED109-INTEGRATION-20261123-BN.md` — identical blob SHA `fda8cef88edf6b116de072c586b8860bd6d0fec6`.
2. `A00-AGENTS110-FINANCE-EMI-CUSTODY-20261123-BN.md` — identical blob SHA `7e51abc07a2384fde39f2c932c6cabe7be93b611`.
3. `OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md` — identical blob SHA `2777b78a9b4bd774292ee7f3fbcaaa482bb607a4`.

A **non-force two-parent Git commit** was created using the *unchanged integration tree* `9914987100024457e79ab35f4a9b1d63b118dccb`; the branch update was guarded by expected old HEAD `e160bbb2`. Confirmed immediately afterward: GitHub compare `main...integration` is **ahead 929 / behind 0**. This operation did **not** merge the advanced code into main, alter source/SQL, register migrations, activate a flag or deploy anything.

## Historical divergent branches — no blind merge

| Branch / source | Evidence compared with current A00 | Decision |
| --- | --- | --- |
| `integration/agent-d-89-combined-qa-20261122@11eb3ad9` | Original historical remote-return source diverges (`874b1073` old vs `e311beaab` integrated), but the later `agent-d-opening-http-pg18-qa.ts` retains remote-return and procurement QA flags | **SEMANTIC_REVIEW**: inspect final original source/authorization and test; do not restore older writer |
| `integration/agent-d-93-origin-recovery-qa-20261122@2b4d9fc8` | Historical origin-recovery proposal differs; current 110-manifest position **#106** is `agent_d_g16_reverse_origin_custody_UNNUMBERED.sql`, following newer pharmacy source | **SUPERSEDED_CANDIDATE; FINAL_QA_REQUIRED** |
| `integration/agent-d-97-reconcile-qa-20261122@37ff0bec` | `scripts/agent-d-opening-http-pg18-qa.ts` **identical** blob SHA `8e962740aeb32e6ba6e6891e17b5f079e62416d4` in current integration | **TEST_INCLUDED**; older ancestry need not merge |
| `integration/agent-d-101-reconcile-qa-20261122@5e56148a` | Head-only change is historical `AGENT-D-ORIGIN-RECOVERY-101-20261122.md`, not part of current A00 manifest. Current #106 proposal covers successor source | **HISTORICAL_DOC_ONLY; KEEP_OLD_BRANCH** |
| `task/agent-a-damaged-pack-custody-20261121@ed7a8d16` | Old `agent_a_whole_pack_transfer_loss_UNNUMBERED.sql` **not** present in current A00. Current manifest **#65** `serial_p0_whole_pack_transfer_loss_UNNUMBERED.sql` contains broader whole-pack loss writers including `g16_exact_sealed_transfer_roots`; old loss SQL has a different function set | **POTENTIAL_SUCCESSOR; EXACT_BEHAVIORAL_PARITY_NOT_PROVEN**. No old SQL copy/admission |
| `task/agent-a-sealed-pack-sales-20261121@06c4ba35` | Old `serial_p0_combined_sealed_loose_return_UNNUMBERED.sql` **not** present; current manifest has **#37** `serial_p0_canonical_mixed_returns_UNNUMBERED.sql` and **#90** `agent_a_tracked_mixed_pack_return_UNNUMBERED.sql`. Old/new canonical restore functions overlap but are not blob-identical | **POTENTIAL_SUCCESSOR; EXACT_BEHAVIORAL_PARITY_NOT_PROVEN**. Verify paid cancellation / mixed item return before closure |

### Other open legacy PR lineage

- SEC-P0 `integration/a00-sec-p0-provenance-finishing-20261119`: serial membership SQL blob `3657fbb5a6b32fee4c3e9ccee0bf2478e01abebd` and ACL regression test blob `574bffde28d19de0a3f1a3b00ecd5a85b3427b86` are **identical** in latest A00. The original draft PR may remain open for provenance; remerge would duplicate a security candidate.
- Draft serial GRN PR #123 / G16 R2 PR #117 / tracked-order PR #116 / migration audit PR #114 branch tips are **ancestors of current A00** (0 ahead) and therefore must not be merged again simply because their PRs are open.
- Android history/Google auth PR #113 `fix/android-google-bill-history-20261119@1d9d58f6` is **divergent** and its historical documentation is not on A00. Native credential/login and production release gates are unresolved; do not blindly merge auth/network changes.

## What must be tested before marking branch reviews CLOSED

1. Compare *effective SQL function bodies*, permission grants, deferred triggers and row-security requirements for old Agent A whole-pack loss versus A00 current #65; prove authorization, exact whole-root membership, single original stock/COGS movement, denied split/duplicate/replay and rollback under disposable PG18.
2. Compare legacy mixed sealed+loose **actual full/partial return and paid/unhanded cancellation** against A00 #37 and #90, including exact original physical serial events, refund/COGS and wrong shop/branch rejection.
3. Verify D-89 historical remote-return attribution against latest A00 source, and rerun relevant remote history QA on *clean final code* rather than conflating old commits with newer replaced SQL.
4. Run latest SEC-P0 permissions and serial positive path against exact A00 final schema; previously identical file blobs establish inclusion only, not release certification.
5. Android PR #113 needs explicit shared-source conflict, authentication/network security, native build and real-device signoff; do not reuse its debug APK as a signed release.

**Status: SOURCE_REVIEW_IN_PROGRESS / RELEASE_HOLD.** This audit records GitHub file/ancestry evidence, **not** new executable PG18/browser/hardware tests. Historical branch commit counts do not establish missing functional code. Do not merge old unadmitted migrations into the current manifest, rewrite existing 87 registered migrations, modify any live database, or move current unfinished features to V2. A00 must keep the main release gate closed until actual ACTIVE business posting and independent final-SHA acceptance pass.

## Additional focused local source tests (same-day)

On the existing local A00 checkout at `/data/pos/ozzyl-a00-final-complete-20261122` (source checkout at `e160bbb2` before the ancestry/doc-only commits), the following commands executed successfully:

- `node --test tests/sec-p0-serial-pack-acl.test.mjs` — **3/3 PASS**, 0 failed.
- `node --import tsx --test tests/serial-physical-pack-plan.test.ts` — **10/10 PASS**, 0 failed. Covers exact sealed carton/box opening, repack, duplicate IMEI, wrong GRN/location/batch, loss/return history, and no phantom stock in planner.

**Limitations:** The checkout has an unrelated pre-existing uncommitted change in `src/retail/purchase-routes.ts` that was not touched. These tests are local **source/contract checks only**, not final clean-SHA certification, database transaction proof, Android device acceptance or production release evidence. The checks do not establish that current A00 SQL #65/#37/#90 exactly supersedes every historical pack-loss/mixed-return behavior.

The 2026-11-23 owner policy was additionally moved to the top of `AGENTS.md` on main and integration with identical file blob `45b5f070b2ba6911c81d624f1e30d9ae96908a18`; a no-tree-change ancestry merge brought that main documentation commit back to A00 at `96915d3b8741dcf98c844240add86d7853e37931`. No production changes.
