# Agent 14 — G15/G16 narrowly scoped foundation (2026-11-13)

Status: **SOURCE CANDIDATE ONLY — NOT ENABLED, NOT MIGRATED, NOT DEPLOYED**.

## Existing source reused
- Fastify/PostgreSQL single tenant store: `src/db.ts`, transaction-local `app.shop_id`; shop membership `src/auth.ts`.
- Online authoritative checkout: `src/app.ts`, existing `idempotency_keys`, stock, invoice/payment/audit, existing cash/return mechanisms.
- Reuse one React/Vite bundle inside Capacitor. Agent 06 owns durable held cart; Agent 03 owns Guest Invoice Maker and its IndexedDB store. No duplication or edits to these owners.
- Baseline source main was `ffe6eeec4` in a clean, isolated Agent14 worktree. G15/G16 ADR and 61–065 migrations inspected.

## B1 branch read access
- `src/branch/branch-grant-repository.ts` defines read-only query contract. It must be called ONLY from a correctly initialized `scopedTx` with fresh authenticated identity and shop scope. It rechecks active shop membership, revoked invite, live branch and cashier branch grant. Shop owner has read access to shop branches; cashier requires explicit active per-branch grant.
- `docs/agent14-candidates/g16_branch_grants_UNNUMBERED.sql` is a **non-executable deployment candidate**, not added to `src/migration-manifest.ts`. It defines branches and grants with composite shop FKs, forced shop RLS and SELECT-only `ozzyl_app`. There is no generic grant writer. Creation, revocation, branch management and financial authorization require a separate audited authenticated writer. No live read endpoint was registered.
- No branch-scoped sale/stock/transfer has been enabled. These require B2's opening balances, append-only location ledger, reservation migration, transaction locks, attribution & 2-shop/2-branch PG18 QA. Creating just a branch table is not valid stock migration.

## O1 offline draft foundation
- `shared/g15-offline-draft.ts` holds only bounded **ephemeral in-memory** drafts (no IndexedDB/localStorage). Web Crypto SHA-256 canonical-payload integrity and random UUIDs require secure browser context, TTL and per-user/shop filtering. All states display non-posted labels unless explicit server commit acknowledgement is provided.
- No session token is persisted. Operator review checks reauthenticated session, active membership, branch grant, fresh policy/price/stock; unknown HTTP outcome reuses original key+payload. No connection-change auto-submission.
- An untrusted client commit flag alone is not sufficient evidence for financial acceptance in production: **existing checkout response/status validation must be bound to authenticated response and idempotency replay** before wiring UI. Draft created timestamp never becomes a financial event timestamp.
- Android secure Keystore-backed AEAD/anti-replay adapter, browser XSS/privacy review, device loss/logout, storage recovery, authenticated queue persistence, receipt reconciliation and user UAT are still OPEN gates.
- This contract is not a live queue, and checkout stays online-only. No offline receipt, money movement, stock adjustment, warehouse transfer or invoice number has been created.

## Security / QA and integration gates
- Run `node --import tsx --test tests/agent14-foundation.test.ts`, `npm run typecheck`, `npm run build` on isolated checkout. Pg role/RLS candidate requires new disposable PG18 DB and dedicated app role before any B1 migration activation.
- Fail closed: missing branch grant, revoked session, inactive membership, no internet, stale price/stock, unknown COMMIT, changed payload, expired draft. No cross-shop read.
- A00 owns unique migration number, shared `src/app.ts` registration, browser UI, authenticated writer, code integration, combined regressions, PG18 concurrency, failback and release. Preserve G15/G16 **OFF**. Do not label pure-contract tests as full PG18/browser/device readiness.

## Verified isolated evidence (2026-11-13)
- `node --import tsx --test tests/agent14-foundation.test.ts` — **12/12 PASS**.
- `npm run typecheck` — **PASS**.
- `npm run build` — **PASS** (existing bundle-size warnings only).
- `scripts/agent14-pg18-qa.ts` on temporary `postgres:18` at localhost with disposable database — **7/7 PASS**: FORCE RLS, 2-shop isolation, least-privileged app role, composite FK, grant revocation, 16 parallel reads. SQL candidate was exercised only in isolated test DB, not a schema migration.
- No live browser/HW, persistent encrypted offline data, financial posting, recovery/PITR or production tests claimed.

## Future phases
1. **B1 release candidate:** coordinate reserved SQL migration, proper owner-authenticated CRUD/grant writer, branch read route, two-shop RLS + concurrency tests, A00 approval.
2. **B2 inventory:** per-location on-hand/reserved ledger, immutable transfer/receipt events, reconciled opening balances, stock counting and handover alignment with Agents 05/06/07/11.
3. **O2 sync:** Android encrypted private queue + session identity checks; exact request digest, server status query/replay on unknown outcome, current price/stock and operator approval, failure-injection tests.
4. **O3 activation:** web/Android E2E, lost-network and recovery, merchant/hardware UAT, owner GO/NO-GO, independent restore and deployment safety gate.
