# OPS-07 — Safe repository cleanup, restore-role and issue/PR reconciliation

**তারিখ:** 2026-12-05 (Asia/Dhaka). **Base Main:** `153a8e8ffa99f924b0efd0afeb37e75569402a7f`. **Operator:** A00 scoped cleanup. This is a repository/operational evidence update only, not a new application release.

## ১. বাস্তব Git cleanup

Started from the existing [2026-12-04 cleanup report](POS-MASTER-TRACKER-BN.md) and the preserved local `/data/pos/pos-merged-cleanup-report-20261204.json`. The new bounded **read-only plan** is `/data/pos/pos-merged-cleanup-report-20261205-plan.json`; it was generated from refreshed exact GitHub Main ancestry, process/Docker working directories and native `git status --ignored`. The prior report was not overwritten.

Initial 2026-12-05 census: **260 registered worktrees**, **348 GitHub branches**, **294 local branches**. Of 260 worktrees, the plan marked 168 dirty/untracked/ignored evidence, 74 non-ancestors of Main, 7 active/in-use/inspection-unavailable, 3 protected production/release paths, 4 outside the allowed root and 2 primary/current (including this temporary audit checkout). **Only two were eligible**, one of which was the current OPS-07 checkout itself. No mass deletion was attempted.

A single historical `/data/pos/pos-gl05e-invoice-source-20261205` checkout, source `c6df65044e77bcf990eed8697a969327172048a3`, was proved clean except reproducible `node_modules/`, no process CWD or Compose source references, and source ancestor of refreshed GitHub Main. Removed through native **`git worktree remove` without force**; exact-head local `task/gl05e-invoice-source-mapping-20261205` was safely deleted; its remote ref was deleted using the verified exact expected SHA (not a history rewrite).

Six more obsolete **local + remote branch pairs** were deleted with each local head exactly equal to the remote head, every commit an ancestor of refreshed Main, none checked out, one atomic remote delete batch protected by exact-SHA leases, then native `git branch -d`:
- `task/gl05c-payment-mapping-settings-20261204`
- `task/gl05d-immutable-journal-20261205`
- `task/gl05f-revenue-tax-mapping-20261205`
- `task/gl05g-source-admission-20261205`
- `task/gl05h-payment-source-engine-20261205`
- `task/gl05i-correction-source-review-20261205`

**Verified removal:** 1 worktree, 7 GitHub refs, 7 local branch refs; **no** force-removal of dirty worktrees, unmerged source or production checkout. Final observed counts: **259 worktrees**, **341 GitHub branches**, **288 local branches**; a parallel contributor also opened another local checkout during the run, so local net count differs from this operation's seven exact deletions. Source history remains available from Main.

Two tempting candidates `task/gl05-journal-validation-20261204` and `task/gl05-payment-source-mapping-20261204` had **different local and remote heads**; retained without forcing or guessing which head to discard. Recent GL05O/P/Q, retained merged-release worktrees, dirty/unmerged projects, backup/evidence worktrees and protected remote refs were not removed.

## ২. Backup/restore role compatibility

- `node scripts/v11-backup-restore-role-parity-readonly.mjs` returned **`BACKUP_RESTORE_ROLE_PARITY_PASS`**, 28 production roles / 26 disposable placeholder roles, missing **0**, `scheduledEqualsReviewedSource=true`, `productionModified=false`.
- The old `task/v11-20261204-scheduled-restore-roles` had four unique historical commits, but its `scripts/pilot-restore-check.mjs` role bootstrap is now **byte-for-byte equal** to current Main. The existing 15 newer commerce/G16/marketing/SMS NOLOGIN role placeholders are already present and documented in [restore-role repair](POS-V11-BACKUP-RESTORE-ROLE-REPAIR-20261204-BN.md). Their actual isolated recovery and ACL checks were previously completed; **not repeated** for documentation-only OPS-07.
- The same old branch contains historical diffs in `scripts/cp88-r2-joined-media-restore-qa.mjs` and `scripts/verify-production-copy-preflight.mjs` that remove current CP88 mode/isolated media checks. **Do not wholesale merge or delete it**; any remaining unique behavior needs source review against current security semantics.
- Read-only production log review `node scripts/a00-audit-backup-freshness-readonly.mjs --require-paired-media` returned **`FRESH_DB_MEDIA_RESTORE_MARKER`**; latest authenticated marker **2026-12-05T03:25:01.638Z**, 37 successful markers, encrypted DB restore evidence true, joined private media evidence true (1 object and 1 active metadata reference). This is the **existing secure log's reported evidence**, not a new independent cold restore or another recovery certification.
- Historical `origin/task/a00-release-evidence-20261202` retains one non-ancestor evidence commit `ececb0d3` with three 2026-12-02 readback/roster documents. Historical evidence not currently merged; **preserved** rather than deleted or reclassified as current Production proof.

## ৩. Issue/PR live census — read-only

GitHub repository API returned **28 open issues** and **8 open PRs** on 2026-12-05. The prior tracker noted 33 open PRs in an older snapshot; it must not be treated as the current count. No issue/PR was force-closed or labelled resolved merely because source code exists.

**Issues for actual scoped follow-up:** #138/#143 (funded warranty G10/G16), #23 (legacy identity security—validate against latest Auth 064+ before disposition), #11 (cash drawer/return merchant and physical QA), #36–41 (MUS remaining acceptance), #46–51 (electronics/EMI/SMS), #12 (G11). Independent local source/test/live evidence should determine resolution, not old issue status alone.

**Open PRs requiring source-level classification:** #142/#141/#132 funded warranty QA/HOLD; #131/#130 older POS/ERP roadmap proposals; #129 QA-only cash correction; #34 retired integration HOLD; #14 security role proposal. Do not merge duplicate/stale PR source wholesale, and do not close those with unverified unique changes. Repository Main is canonical; current owner workflow uses direct local QA + non-force integration.

## ৪. Production boundary and remaining OPS-07

During this cleanup the live app was `ozzyl-billing:gl05p-inventory-096058a6-20261205`, OCI source `096058a6f71f7c3d21286a109d8131a9878d289a`, **healthy**, installed SQL ledger **259**. Git/doc updates did not restart app, database, backup jobs, image, network or volumes.

Remaining: manually review the preserved divergent role/restore branch differences; classify eight open PRs by actual source overlap and unique changes before closing; triage open issues with current test evidence; safely reduce clean merged branches/worktrees only when non-active and exact-SHA verified; physical device and merchant UAT remain separate OPS-04/05 dependencies. **OPS-07 is PARTIAL, not DONE.**
