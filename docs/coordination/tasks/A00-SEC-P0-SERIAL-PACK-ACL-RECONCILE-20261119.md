# A00 SEC-P0 — serial pack provenance denial integration and real PostgreSQL evidence (2026-11-19)

**Result: SOURCE SECURITY FIX VALIDATED; OVERALL G16/MUS/FIN RELEASE HOLD.**

## Exact inputs, ownership and integration

- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Source integration parent: `integration/a00-final-g16-mus-serial-fin-r2-20261119@6c9c877fa85adcd5093d2cf6e31a2f2b905be22f` (PR #117).
- Independently identified direct metadata forgery: SEC-P0 PR #119, head `e3dbdffb377f055709d2f2545791e570ab210117`; PR #118 independently proposed equivalent ACL fence and source regression.
- New isolated integration branch: `integration/a00-sec-p0-provenance-finishing-20261119`, worktree `/data/pos/ozzyl-a00-sec-p0-provenance-finishing-20261119`.
- Applied PR #119 by non-force, conflict-free local Git merge. Reused PR #118's independently authored `tests/sec-p0-serial-pack-acl.test.mjs` without merging a second competing SQL copy.
- For isolated test port independence, restricted `scripts/a00-final-combined-candidates-pg18-qa.ts` and `scripts/sec-p0-pack-dml-pg18-qa.mjs` to validated numeric `G16_QA_PORT` on **127.0.0.1 only**. Their defaults remain `55718`; actual clean test used `55888` because `55718` was occupied. No external database URL accepted.
- All changes are **candidate SQL / QA / documentation only**, no original stock, serial, Finance or invoice writer altered. No other agent worktrees modified.

## Real disposable PostgreSQL 18 — same combined database

Dedicated task container `ozzyl-a00-sec-p0-qa55888-20261119`, labeled `ozzyl.qa=sec-p0-20261119-disposable`, with loopback `127.0.0.1:55888/g16qa`. Synthetic fixtures only, no production credentials or connections.

1. `G16_QA_PORT=55888 node --import tsx scripts/g16-pg18-runtime-qa.ts`: **36/36 PASS**. Applied canonical **87** migrations plus unnumbered location/ACTIVE sale/Finance review SQL. Original Fastify HTTP, invoice/cash source, concurrent sale/transfer, FORCE RLS, revocation and rejection preserved.
2. `G16_QA_PORT=55888 node --import tsx scripts/g16-tracked-order-pg18-qa.ts`: **13/13 PASS**, authentic tracked-order Fastify, partial handover, cancellation, session/cross-shop and concurrent transactions.
3. `G16_QA_PORT=55888 node --import tsx scripts/a00-final-combined-candidates-pg18-qa.ts`: **PASS**. Added original GRN, witnessed opening, serial pack and piece-count review candidates to **the same database**, verified five relevant tables FORCE RLS, app-role pack INSERT denied, no direct location UPDATE, no Finance mutation grants, unchanged 87-entry migration ledger. Patched serial pack SQL SHA256: `242ffe3f65a5741bb28484ea8baa6b8f7b018f16d68c2bd266bb886dffe6690c`; it is a candidate hash, NOT an approved applied migration.
4. `G16_QA_PORT=55888 node scripts/sec-p0-pack-dml-pg18-qa.mjs`: **PASS**. For `ozzyl_app`, all INSERT, UPDATE, DELETE privileges denied on all three pack metadata tables. Direct forged GRN event, SEALED container and serial membership SQL INSERT attempts individually rejected **PostgreSQL 42501**. FORCE RLS and NOLOGIN role properties checked.
5. `G16_QA_PORT=55888 node --import tsx scripts/g16-original-grn-pg18-qa.ts`: **11/11 PASS** on same database, original authenticated GRN, stock/location original event conservation, rollback, idempotency and LEGACY compatibility. This proves the original non-serial GRN path remains usable; **does not** certify persisted serial pack GRN/open/repack.

Additional focused checks:
- `node --test tests/sec-p0-serial-pack-acl.test.mjs`: **3/3 PASS**.
- `npx tsx --test tests/serial-physical-pack-plan.test.ts tests/mus03-transaction-adapters.test.ts tests/electronics-serial-domain.test.ts`: **29/29 PASS** (domain and planner; not persistent canonical pack operations).
- `npm run typecheck`: PASS.
- `git diff --check`: PASS before push.

## Explicit remaining release blockers

- Direct app pack writes are now denied by privilege fence. The existing pack adapter that previously depended on those grants will **fail closed**; there is still **no independently certified narrow authenticated serial-pack metadata executor** that validates active session, branch, original GRN and immutable serial membership inside the original `scopedTx`. Do not silently re-grant generic `ozzyl_app` DML or activate pack opening.
- Full positive Carton→Box→Piece persisted GRN/open/repack/sale/transfer/return/warranty, and multi-branch browser/hardware acceptance absent.
- Original tracked paid sale/late collection/refund/void/cash shift/COGS and source migration all-installation lineage remain separate P0 gates.
- Security, Stock, Finance and Migration owner independent approvals must be repeated on **the final future integrated SHA**; the independent finding on the original `6c9c877f` is not automatically recertified by a successful focused regression.
- Source SQL remains `sql/candidates/*_UNNUMBERED.sql`, manifest unmodified, feature flags OFF, no production SQL, no main merge, no deployment.

**Decision: SECURITY PATCH CANDIDATE REVIEWABLE / RELEASE HOLD.** This branch is not a full G16 release; do not equate 36+13+11+29+3 PASS with original serial positive-path certification.
