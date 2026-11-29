# A00 — Original tracked Nonstock postcommit Fastify recycle and replay

**Date:** 2026-11-29. **Reviewed base:** GitHub Main `1b15bfea3aaf3efa5b07bd3b459a94c759e46d73`.
**Task branch:** `task/a00-nonstock-postcommit-app-restart-20261129`.
**Scope:** Only existing original authenticated G16 test fixture and its original wrapper receipt assertion. No runtime `src/`, SQL, pinned proposals, frontend, Android, release admission flags or Production files changed.

## Executed evidence

```sh
NODE_ENV=test A00_NONSTOCK_RESTART_REPLAY_QA=YES node scripts/a3-232-g16-business-qa.mjs tracked-mixed
```

Exit **0**, ~30.8s, isolated PostgreSQL 18 disposable cleanup PASS; original authenticated **3/3** selected G16 cases. Explicit output:

- `A00_APPROVED_ROLE_DEFERRED_MIXED_COMMIT_DENIED_PASS` (existing test).
- `A00_NONSTOCK_RESTART_POSTCOMMIT_REPLAY_PASS` (new tested receipt).
- `A3_232_TRACKED_MIXED_ORIGINAL_AUTHENTICATED_PASS`.

The original paid mixed intact/damaged tracked order first produced one actual refund, original approved mixed partition and damaged-serial Nonstock recovery. Two different keys raced for the original salvage restore: one **200** and one **409**, with exactly one movement, COGS recovery, Serial event, location event and persistent idempotency entry. After commit, the existing test closes and builds a **new Fastify instance** while the same isolated PostgreSQL 18 database remains running. The persisted winning key replay then returns **200** with `replayed=true`, the identical original Serial event id, stock movement id and recovered COGS; the losing key returns **409 / G16_NONSTOCK_SALVAGE_ORIGINAL_EVIDENCE_REQUIRED**. The original full **20-table count and row-content digest** across Finance, Stock, Serial/Custody, COGS, audit and idempotency and the product's physical facts remain identical after restart/retry.

The existing nested source harness now **requires** `A00_NONSTOCK_RESTART_POSTCOMMIT_REPLAY_PASS` when the opt-in environment variable is set, rather than silently passing if the extra test does not run.

## Qualification boundary

This simulates **a lost HTTP response after a successful COMMIT followed by application recycle**, not an actual process crash between DB commit and response, PostgreSQL crash, backup restore or arbitrarily timed killed process. It is substantive original business replay evidence for the excluded joint Nonstock alternatives, but not the entire seven-SQL semantic equivalence certificate. Existing A2 **HOLD**, A6 **NO-GO**, independent encrypted R2 byte restore, merchant physical device/signing/stock witness and 72→232 release admission remain open. No Production write or deploy occurred.
