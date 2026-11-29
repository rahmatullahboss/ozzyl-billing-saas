# A00 — Original authenticated Fastify process SIGKILL at the PostgreSQL COMMIT boundary

**Date:** 2026-11-29. **Base verified remote Main:** `58cf7a84e895fbc951adafb532b41a56877e4890`. **Task branch:** `task/a00-g16-real-process-crash-commit-20261129`.
**Scope:** test-only original authenticated Fastify/PG18 fixture `scripts/agent-a-sealed-sales-pg18-qa.ts`, its source-owned wrapper, and two new loopback-only crash worker/driver scripts. No `src/`, SQL, canonical migration manifest, registered 87, proposed 145, frontend, Android, CI guard or Production modification.

## Test-first failure and correction

The previous `6c917505` Fastify instance recycle/replay was a controlled **postcommit restart**, not real process death. This task adds an actual independent Fastify child process and kills it on the original Nonstock salvage transaction's COMMIT boundary, leaving the same disposable PostgreSQL 18 server alive for forensic comparison. Initial attempts failed rather than falsely passing because the test targeted `g16_writer` when the original salvage route actually uses `scopedTx(ozzyl_app)` plus narrowly approved `g16_restore_nonstock_tracked_serial` SECURITY DEFINER, and because pg-pool also invokes `connect(callback)` internally. The final harness respects the original role path and preserves native callback-mode connection handling. No application role/configuration was changed.

The opt-in worker refuses Production, remote DB targets or non-loopback PG: it validates `NODE_ENV=test`, `G16_QA_PORT=55xxx`, the exact `127.0.0.1/g16qa` target for all three expected synthetic PostgreSQL roles, and `!GITHUB_ACTIONS`. It binds the child HTTP server only to `127.0.0.1`, instruments only original transaction clients and arms only after the real successful `SELECT public.g16_restore_nonstock_tracked_serial(...)` result. Parent requires the child to be terminated by actual operating-system **SIGKILL**, HTTP connection failure rather than an HTTP response, and an unambiguous synchronous stdout boundary marker.

## Actual changed-path execution

```sh
NODE_ENV=test A00_G16_COMMIT_ACK_KILL_QA=YES node scripts/a3-232-g16-business-qa.mjs tracked-mixed
```

**Exit 0**, ~34.3 seconds (first fully wired two-phase test), original authenticated tracked mixed **3/3**, isolated PostgreSQL 18 disposable cleanup PASS. Both precommit and post-ack marker receipts were required by the source-owned wrapper; `A00_G16_REAL_PROCESS_SIGKILL_AFTER_COMMIT_ACK_PASS` printed.

1. **PRECOMMIT:** Child executes the real approved SQL function and updates its original idempotency record inside the current transaction, then is **SIGKILLed before sending COMMIT**. No HTTP response is received. The separate parent checks exactly equal before/after 20 original shop table row counts and deterministic MD5 row-content hashes across invoice/payment/refund, location and physical stock, Serial, Custody, COGS, idempotency and audit; stock/location facts and Finance counts are unchanged; the idempotency key is **absent**.
2. **POSTACK:** A fresh original Fastify child executes the identical authenticated request and original `ozzyl_app` transaction. The worker awaits PostgreSQL `COMMIT` success and immediately **SIGKILLs** the process before the HTTP reply. The parent proves a persisted matching idempotency result, same Serial event identity and stock movement.
3. **Recovery/replay:** The original parent Fastify app replays the same key, receiving `HTTP 200`, `replayed=true`, exact durable `eventId`, `stockMovementId`, and recovered original COGS. A different key for the already-restored physical Serial gets `409`, and a different payload on the committed same key gets `409`. The original 20-table row-content hashes remain bit-for-bit identical after replays; exactly one stock, COGS, location, Serial and idempotency event exists, without an extra refund or payment.
4. **Existing unaffected paths:** Approved-role deferred incomplete mixed partition and runtime SQL role escalation negatives still execute as part of original 3/3 cases. No alternative excluded SQL file was applied.

**What this proves:** Actual OS process death immediately **before** PostgreSQL COMMIT issuance and immediately **after** PostgreSQL COMMIT acknowledgement, in an original authenticated Fastify/PG18 Nonstock salvage transaction. The precommit case rolls back, the acknowledged case durably replays exactly once with no duplicate financial/stock effects.

**What this does not prove:** A PostgreSQL server crash *during an in-flight COMMIT*, WAL/PITR, an unacknowledged COMMIT outcome in the middle of network failure, post-release repair from a genuine paired R2 archive, imported malformed customer pack history, a privileged producer's completely forged signed event graph or physical merchant stock. Independent A2 seven-alternative overall semantic admission remains HOLD, A6 whole-V1 remains NO-GO; SQL 145 proposed are still review-only. No deployment.
