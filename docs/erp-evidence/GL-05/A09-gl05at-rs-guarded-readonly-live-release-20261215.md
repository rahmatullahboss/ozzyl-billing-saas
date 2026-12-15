# GL05AT-RS — guarded read-only app release and production offsite-backup cron repair

**Date:** 2026-12-15, Asia/Dhaka. **Base:** GitHub Main `83b016d20e4c9bd66867fb64a83ba22fb6492cc0` (PR #168 merged). **Previous deployed app:** `ozzyl-billing:gl05an-tax-receivable-readonly-20261214` revision `044ca86f62201fd95d320dc31180c2ddcc50cbb3`.

## Read-only production defect repair (completed before app release)

The 03:25 UTC daily production R2 backup cron referenced an **obsolete merged worktree**: `/data/pos/ozzyl-billing-release-a00-20261214-ce7cf369`. That path was missing after historical worktree cleanup. The 2026-12-15 scheduled backup also failed before producing a valid encrypted pg_dump/restore receipt. This prevents a safe production app release.

A permanent, *separate* checkout `/data/pos/ozzyl-billing-backup-runner`, detached and pinned to Main `83b016d2`, was created. It references the existing protected `.env.production` and the same permission-restricted `logs` directory; explicit `BILLING_BACKUP_DIR=/data/pos/ozzyl-billing-production/backups/production` guarantees the encrypted local archive remains in the unchanged production backup directory. The backup job successfully created a new encrypted PostgreSQL dump and the canonical `backup-offsite.mjs` successfully verified **private R2 DB upload/download SHA-256, disposable isolated PG18 restore with preserved ACL, private media archive/metadata restore**. Audit marker:

- `OFFSITE BACKUP PASS` on `2026-12-15T09:40:23.207Z`.
- `G11_PAIRED_R2_BACKUP_V2` — media objects 1, active DB media references 1, independent DB and private media restore PASS.
- `node scripts/a00-audit-backup-freshness-readonly.mjs --require-paired-media`: **`FRESH_DB_MEDIA_RESTORE_MARKER`** (52 successful historical markers; Production database unchanged).
- Replaced only the one obsolete 03:25 UTC POS cron line with the permanent checkout and the same production log/archive paths. Verified crontab byte-for-byte otherwise unchanged, including unrelated HMS and Homeo crons. Status: `POS_DAILY_BACKUP_CRON_REPAIRED`.

The permanent backup runner must **never be removed as a temporary QA worktree** or switched to a random stale release. Existing R2 backup objects and local archives must not be deleted without the separate retention policy.

## Release scope and safety

`scripts/gl05at-rs-live-readonly-release.mjs` is a narrowly forked GL05AN exact-source/compose parity guard. It permits only the 10 currently identified unnumbered private SQL candidates and read-only source/UI changes between the previous app image revision `044ca86f` and new Main. It also verifies:

- clean exact GitHub Main checkout and exact-Main image label, dist Web/API bundle SHA-256, immutable Parent image with identical runtime env, user, healthcheck, entrypoint and volumes;
- current app and PG health, PostgreSQL migration ledger name/hash parity (328), no broad app GL journal INSERT privilege, actual paired DB/media restore backup freshness, 5% host storage safety;
- exact Compose overlay **app image only**, no env, mount, network, secrets, PG service config or unrelated feature flag drift;
- post-cutover app health/ready, same PG container, source journal/stock/refund/payroll census, forbidden anonymous Owner/Restaurant API, no automatic posting, guarded old image rollback on failure.

**This release is read-only.** No new PostgreSQL migration, privilege, UI payment action, tax allocation, COGS posting or refund settlement is enabled. No GL05AS/GL05AT-TX private function is installed in Production; the normal app DB user cannot gain protected tax access. The visible new screen is a documentary source/payout triage, not merchant accounting approval.

## Safety gates and operator actions

- Preflight: `node --experimental-transform-types scripts/gl05at-rs-live-readonly-release.mjs preflight`.
- Explicit app-only activation after reviewing guards: `GL05ATRS_OPERATOR_RELEASE=YES node --experimental-transform-types scripts/gl05at-rs-live-readonly-release.mjs apply`.
- A tested, pinned Docker image must be built from the actual Main dist artifacts before running either command; do not bypass backup/storage/census checks or manually run `docker compose up` outside the guard.
- Release outcome/verified source label and live health must be recorded separately after actual deployment; this document's existence is **not** itself deployment evidence.

## Remaining finance gates

A registered, locked, independently reviewed GL05AM COGS writer and separate compensating AR/Revenue/Tax journals remain unavailable for Production. Tax-bearing Partial Return requires confirmed canonical line allocation and fiscal VAT treatment; GL05AN/AT/TX readbacks do not authorize that split. External provider/bank settlement and independent cash handover evidence are also not proven. Never enable write-side journal permissions from a read-only source result.
