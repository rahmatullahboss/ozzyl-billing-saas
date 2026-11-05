# 18 — Local Git, optional worktrees, GitHub as private backup ONLY
**Owner policy:** No GitHub Actions, no GitHub CI, no PR workflow, no remote branch-review, no automatic deploy. GitHub stores source snapshots; all development/branching/worktrees/tests/local main merge happen on the local server.

## Repo
Project root: /data/pos/ozzyl-billing-saas (independent Git repository; NOT a NexoPOS subdirectory).
Remote target: github.com/rahmatullahboss/ozzyl-billing-saas, PRIVATE.
.gitignore excludes .env/.env.*, exceptions .env.example, node_modules, dist/build, logs, coverage, runtime DB, backup archives, user uploads, .ai-bridge and local agent artifacts.
Never commit production customer data, payment details, tokens, databases or NexoPOS vendor code.

## Initial creation (only execute once)
cd /data/pos/ozzyl-billing-saas
git init -b main
git add README.md AGENTS.md docs .gitignore
git commit -m "docs: billing-only SaaS architecture and local workflow"
gh repo create rahmatullahboss/ozzyl-billing-saas --private --source=. --remote=origin --push
gh repo view rahmatullahboss/ozzyl-billing-saas --json name,visibility,url
git status --short --branch
Do not pass --add-readme to gh create; local README already exists. If remote exists, inspect it and reconcile rather than overwriting or force pushing.

## Single-agent workflow (all local)
cd /data/pos/ozzyl-billing-saas
git switch main
git status --short # must be clean or preserve pre-existing work
git switch -c task/billing-api
# make changes, run local unit/PG/E2E/test scripts; independent review
git add [owned paths] && git commit -m "feat: ..."
git switch main
git merge --no-ff task/billing-api  # non-force; review conflict by hand
npm run verify:local  # only when implemented, and must pass
git push origin main # GitHub private BACKUP ONLY, never deploy
git branch -d task/billing-api  # ONLY after integrated

## Optional local isolated worktree
git worktree add ../ozzyl-billing-agent-ui -b task/ui main
# agent edits and commits only its worktree, tests locally
git switch main
git merge --no-ff task/ui
# re-run local test suite
git push origin main
git worktree remove ../ozzyl-billing-agent-ui  # ONLY after confirming clean/merged

## Conflict policy
Only one integrator owns local main; task ownership file map; preserve all uncommitted work and don't force merge. Never 'git reset --hard', force push, delete branches with unmerged work, or delete existing NexoPOS worktrees.

## Mandatory local verification
Local QA uses disposable PostgreSQL + seeded two shops and cashier accounts. Run lint/typecheck/unit/DB/E2E/security + repeat/void + role denial before merge and AGAIN on main. Record commit SHA, command, timestamp, tests pass/fail and evidence in local QA report. Never fake status, never let git push imply app works.

## GitHub settings
**Verified 2026-11-05:** https://github.com/rahmatullahboss/ozzyl-billing-saas is PRIVATE, default main, original docs commit 7d17920 was pushed. GitHub repository Actions setting is explicitly DISABLED (API returned enabled=false). No .github/workflows files. Keep disabled and never configure remote deploy. Pushes are source backup only.
No GitHub CI means code push is not a build quality signal; local release gate is mandatory.

## Remote recovery
If local machine fails, clone from private GitHub, then restore production PG separately from independent encrypted backup. GitHub cannot restore customer records or runtime environment.
