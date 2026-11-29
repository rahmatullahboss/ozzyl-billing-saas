# A00 — Isolated PostgreSQL 18 server crash / WAL / lost-COMMIT acknowledgment

**Date:** 2026-11-29. **Repository:** `rahmatullahboss/ozzyl-billing-saas`. **Source base when authored:** Main `e38a4deb00d81af82fb4dd0f9b5836162446019a`.

## Why

The already-passed original G16/Fastify process-death tests prove **client/app process SIGKILL** before COMMIT rolls back and after PostgreSQL COMMIT acknowledgment supports same-key replay, plus Fastify restart exactly-once; they do **not** prove that PostgreSQL's own server crash recovers WAL, nor independent customer private-media backup restore. This targeted new software-only test closes the isolated PostgreSQL server-process boundary.

## Test sources and safety

- `scripts/a00-pg18-wal-crash-qa.mjs`: the only runner, requires `NODE_ENV=test A00_PG18_WAL_CRASH_QA=YES`; refuses GitHub Actions, inherited external DATABASE URLs, PGHOST/PGPORT, missing local cached images; validates source SHA and optional expected SHA. Creates a **unique individually labeled disposable** `postgres:18` Docker container whose PID 1 is `sleep`, so the PostgreSQL server itself can be immediately stopped/restarted repeatedly without deleting local QA WAL/data. PostgreSQL data lives only in a disposable 1 GiB tmpfs, with `--network none`, no host port publication, no persisted Docker volume, host R2 access or external DNS. PostgreSQL server version 18, `fsync=on`, `synchronous_commit=on`, TCP 127.0.0.1:55492 **inside** the namespace.
- `scripts/a00-pg18-unknown-ack-client.mjs`: an actual Node `pg.Client` running in a separately labeled disposable `node:22-bookworm-slim` container sharing only PostgreSQL's network namespace. This actual client starts a transaction, records a unique key in a **test table**, sends COMMIT, intentionally drops its TCP socket **without relying on an acknowledgment**. The external runner then immediately shuts down the PostgreSQL server and restarts it to resolve the authoritative state. It never uses real app credentials or merchant ledger.
- Only own QA-labeled Node/PG containers may be removed. Any foreign-labeled container is protected. Existing other agents' stale test containers/worktrees are not touched.

## Real observed cases

Command:
```sh
NODE_ENV=test A00_PG18_WAL_CRASH_QA=YES node scripts/a00-pg18-wal-crash-qa.mjs
```

1. **In-flight transaction:** start a real PostgreSQL transaction with an inserted row and a `pg_sleep`, positively observe its live backend in `pg_stat_activity`, then `pg_ctl -m immediate stop`. Restart the SAME original PG18 data/WAL directory; uncommitted inserted row absent. Marker `A00_PG18_SERVER_IMMEDIATE_CRASH_INFLIGHT_ROLLBACK_PASS`.
2. **Acknowledged committed row:** INSERT with synchronous durability, stop the PG18 server immediately, restart the same WAL directory and verify committed row retained exactly once. Marker `A00_PG18_SERVER_CRASH_DURABLE_COMMIT_WAL_REPLAY_PASS`.
3. **Unknown COMMIT response:** a real Node PostgreSQL client sends COMMIT then destroys its TCP stream without awaiting success; shut down/restart the server again; perform authoritative unique-key readback; only then conditionally reconcile a retry with `ON CONFLICT DO NOTHING`. Verify exactly one correct-amount row, zero pre-COMMIT leak, and no duplicate. In the observed runs the uncertain row had **committed once** before the client lost its acknowledgment (`clientOutcomeBeforeRecovery:1`). Marker `A00_PG18_UNKNOWN_COMMIT_SERVER_CRASH_IDEMPOTENT_RECONCILIATION_PASS`.

**Two consecutive runs: PASS all three cases each**; Node and PostgreSQL test containers both removed, no host port published, `productionModified:false`, `remoteCiUsed:false`. One original client fixture initially emitted an uncaught expected disconnect event; the test properly failed, then an explicit client `error` event handler for the *intentional* disconnection was added and both consecutive full re-runs passed. Neither error suppression nor the synthetic table permits a real app production operation to be marked PASS.

## Explicit qualification limits / release impact

This proves **local PostgreSQL 18 server crash/WAL recovery and a toy idempotency row readback**, independently from the existing original Fastify/G16 process SIGKILL/Nonstock idempotency tests; it does not prove a real Fastify transaction's PostgreSQL server SIGKILL, all critical Finance/Stock table WAL parity, external R2 encrypted archive decrypt/restore, customer records, restored-app auth/RBAC, private-media byte parity, failback, RPO/RTO, real Android hardware or merchant stock witness. Accordingly the whole-V1 release remains HOLD pending independent A2/A6 and the remaining real external gates. Production retains older `candidate-31d8e757` image and 72 installed migrations until independently qualified.
