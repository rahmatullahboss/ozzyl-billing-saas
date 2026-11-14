# A00 Master — 2026-11-14 G10/G12, Auth and Recovery integration checkpoint

**Source-only integration head before this documentation commit:** `115e32c7acd04330edd18296cb30e1d47ad2e111`. **Release:** DRAFT/HOLD. No production migration, R2 write, live financial post, Auth ACL update, provider operation or new Docker image.

## Completed by A00 on this source
- Reviewed and non-force merged all 24 Agent06 G10/G12 candidate commits into A00. These add actual canonical existing tracked-order return/checkout/stock writer-port adapter, unmounted G10 exchange routes and bounded owner-only G12 purge candidate. They add **provisional** `sql/candidates/079_g10_non_cash_exchange_allocation.sql`, not canonical SQL; provisional G12 070 remains unregistered. Never enable G10 or G12 production flags on this evidence.
- A00 **independently reran** Agent06 exact-SHA loopback-only disposable PG18 test scripts on the merged source. G10/079 completed with real canonical checkout/return/stock, concurrent replay and financial rollback PASS; G12/070 runner reported **16** PG18 checks PASS; no provider or production access. Both disposable PG databases were automatically removed.
- A00 **independently reran** Agent12 exact-SHA PG18/Fastify/real Chromium/loopback SMTP security suite: PASS, 65/65 canonical checksum replay, G12 **20 positive + 32 negative** including 9 SQL privilege escalation denials. No live Auth grants/migrations.
- **Full six-shard native PG18 suite at `115e32c...`: 922 tests / 907 PASS / 0 FAIL / 15 SKIP**, all six synthetic migrations/replay/RLS local restore PASS. Offsite private R2 media bytes and production-source ACL restore NOT proven.
- Focused source tests on this SHA: G10/G12 **18/18**, Auth/F6 **11/11**, CP88 **19/19**, TypeScript and Web/API build PASS. G10 release source audit has separate **3/3 PASS**.

## Explicit G10 release BLOCKER (Agent06 owns implementation)
New `scripts/a00-audit-g10-release-scope.mjs` reports `G10_G12_RELEASE_HOLD` and exits 2, **never a release certificate**. It detects missing source-level `EXCHANGE_CREDIT` noncash classification in these seven consumers:
1. `src/app.ts`
2. `src/order-delivery-repository.ts`
3. `src/report-event-export.ts`
4. `src/report-cashflow.ts`
5. `src/customer-routes.ts`
6. `src/retail/analytics-service.ts`
7. `src/retail/ri06-verified-margin-service.ts`

The simple static keyword check is only a necessary cue, NOT evidence of correct account-level math. Before A00 can consider 079 or G10 route registration, Agent06 must implement and prove authentic cash/mobile/bank inflows/outflows excluding the **paired internal** exchange credit, retain internal credit for legitimate receivable/due calculations, never offset twice in sales/COGS/tax/loyalty/refund/CSV/cash drawer, and prove immutable original events, exact integer-poisha reconciliation and owner/cashier multi-shop security with concurrent/rollback PG18 and export/browser tests. V1 intentionally rejects cheaper replacement, tax-on and coupon-affected exchanges; cannot claim general exchange availability.

## Other P0 HOLD and agent boundaries
- **Agent13**: last successful paired DB+private-media backup marker 2026-11-13T03:25:01.465Z, next cycle had a nonzero exit. Fresh source-only audit `STALE_OR_NOT_PROVEN` previously returned exit 2. Diagnosing protected backup logs and real authorized non-CI R2 GET/decrypt/postgres+WebP restore, physical TCP COMMIT-ACK loss, effective role ACL/RLS and achieved RPO/RTO/failback is still required. Live last observed `archive_mode=off`, so arbitrary PITR not available.
- **Agent12**: isolated security certification PASS but new unnumbered `UNNUMBERED_auth_p0_session_delete_lockdown.sql` still needs A00-owned collision-free forward migration version, production-equivalent staged runtime credential test, approved maintenance/rollback evidence. Do not enable G12 or revoke live DB privileges based on test-only certificate.
- **A00**: owns review, safe merge, source scope audit, exact-SHA QA and final release decision. Production remains healthy with 61 migrations through 065, 066–069 not deployed.

No complete independent paired R2 recovery certificate. No production GO.
