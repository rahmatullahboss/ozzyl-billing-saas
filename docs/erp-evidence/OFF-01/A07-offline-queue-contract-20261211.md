# OFF-01 / A07 — Offline queue contract (draft-only) evidence

- Date: 2026-12-11
- Agent: A07 (Offline)
- Branch: `task/a07-offline-queue-contract-20261211`
- Base: `origin/main` @ `3c10b793` (`feat(ap): add by-supplier AP aging grouping`)
- Worktree: `/tmp/opencode/a07-off-20261211` (isolated, fresh from origin/main)

## Scope (bounded, pure contract only)

Implemented one isolated pure contract module for a **draft-only offline queue entry**. No DB, no sync execution, no money/stock commit, no server posting, no offline financial authorization.

## Existing context inspected (read-only)

- `AGENTS.md` (owner policy, reuse-first, risk-based QA, no unauthorized offline money/stock commits)
- `docs/POS-ERP-PARALLEL-AGENT-PLAN-BN.md` (A07 OFF-01: draft-only currently safe; no unauthorized offline money/stock commits)
- `docs/POS-MASTER-ROADMAP-BN.md` (OFF-01 P0 design / P1 delivery)
- `web/commerce/G15ConnectedOfflineGate.tsx` (existing G15 connected offline gate; server-verified, draft-only, no automatic sync/offline financial posting)
- `shared/g15-offline-draft.ts` (existing source-only G15 local draft foundation; not modified)

## Files changed (new files only)

- `src/offline/offline-queue-contract.ts` — pure contract/types/validator
- `tests/offline-queue-contract.test.ts` — targeted node:test coverage
- `docs/erp-evidence/OFF-01/A07-offline-queue-contract-20261211.md` — this evidence

No existing files modified.

## Contract summary

`validateOfflineQueueEntry(input, { now })` is fail-closed and pure. Required bindings/fields:
- `shopId` (non-empty string)
- `deviceId` (non-empty string)
- `sessionId` (non-empty string)
- `idempotencyKey` (non-empty string)
- `createdAt` (valid ISO timestamp)
- `payloadHash` (non-empty string)
- `authExpiresAt` (valid ISO timestamp; **missing or expired => rejected**)

Status enum (contract lifecycle): `draft | pending_sync | rejected | synced`.

Reject codes: `INVALID_ENTRY`, `MISSING_BINDING`, `MISSING_AUTH_MARKER`, `EXPIRED_AUTH_MARKER`, `INVALID_CREATED_AT`, `INVALID_IDEMPOTENCY_KEY`, `INVALID_PAYLOAD_HASH`, `INVALID_STATUS`.

Also exported: `assertOfflineQueueEntry` (throws with code) and `isOfflineAuthMarkerExpired` (fail-closed helper).

## Local QA (targeted)

Command (used existing node_modules symlink in worktree):

```sh
npx --no-install tsx --test tests/offline-queue-contract.test.ts
```

Result: **PASS** — `tests 8, pass 8, fail 0` (duration ~379ms).

## Risk / constraints honored

- No DB.
- No sync execution.
- No offline money/stock commit.
- No production deploy.
- No destructive commands.
- Did not touch `/data/pos/ozzyl-billing-stock-main-final`.
- No hosted CI.
- No fake evidence.

## Blockers / next

- Blocker: none for this pure contract slice.
- Next (separate, needs explicit scope/A00 coordination): decide how this contract maps to G15 local draft persistence/sync policy (still draft-only), including device/session binding source, auth marker issuance, and server-side idempotent replay contract before any connected sync work. Do not enable offline financial posting/sync without approved OFF-01 gates.
