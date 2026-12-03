# Ozzyl Billing agents — GitHub-first editing / local-only QA (owner directive 2026-11-08)

Agents edit on isolated task branches, use local checks on pcare and self-review the exact merge diff. The [current owner workflow](../AGENTS.md) governs release and supersedes historical approval instructions.

1. **GitHub has branches, not hosted Git worktrees.** For routine tasks, agents create unique GitHub task branches from the latest verified remote main, and edit/commit their owned files through the GitHub connector/API. Do not create individual local worktrees merely for editing. Never edit remote main directly while coding.
2. **Large or API-incompatible edits:** only if needed, use a bounded, temporary local checkout/workspace to build or edit. Record the reason. Commit/push the task branch non-force. Preserve every other agent's checkout, worktree, uncommitted files and branch.
3. **Local QA.** Use the guarded local runner where applicable, isolated synthetic data and affected checks. Reuse valid evidence. Run wider checks overnight when useful.
4. **Integration.** Self-review the diff and affected checks, reconcile the current main and merge non-force. Deploy the reviewed source without a third-party sign-off and report what was verified.
5. **Space:** prefer one reusable checkout, shared dependency cache and coordinated test slots; do not multiply node_modules, Docker volumes, build outputs or databases per coding agent. Clean only verified **task-owned disposable** QA files after results and commits are safe; do not remove another agent's work or run blanket rm -rf/git clean/reset --hard/database deletion without explicit owner consent.
6. **Agent report:** task branch/base SHA, tested commit SHA, exact LOCAL test commands and PASS/FAIL/SKIP, review, integration SHA, local-workspace exception if any, disk cleanup, deployment status and blockers.

This approach reduces duplicate worktrees. A local runnable checkout/test environment remains necessary.
