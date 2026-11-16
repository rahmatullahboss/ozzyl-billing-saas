# PHARMACY-FINAL — A00 integration handoff (2026-11-16)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Task branch:** `task/pharmacy-final-custody-integration-20261116`
**Initial task parent:** `f3010bd9` (`task/pharmacy-hardening-20261116`).
**Main inspected:** `58977612f274a9f42e10a4d84e90714545a99ad2`; refresh `origin/main` again before A00 integration.
**PR #45:** draft `integration/a00-mus-release-review-20261115` at `1bfe5f7dea3145414c5da541d3a6040fab3751e4`; **not merged**.
**Production pharmacy selling: OFF / HOLD. No main merge or deployment by this task.**

## Scope and exact safety change

Existing medicine catalog, FEFO, purchase orders/GRN, POS invoice, batch allocations, supplier AP/cash receipt, and stock writers were reused, not recreated. Immutable historical SQL:
- `sql/092_pharmacy_batch_custody.sql`
- `sql/093_pharmacy_supplier_grn_custody.sql`
- `sql/094_pharmacy_partial_original_return.sql`

These three files **were not modified**.

The proposed post-094 extension is still `docs/pharmacy/sql/UNNUMBERED_PHARMACY_POST094_CUSTODY_SAFETY.sql`: it remains outside the migration manifest and is not production-executable. A00 alone must verify it, choose a currently free **forward-only** SQL number, update `src/migration-manifest.ts`, and test the complete integration SHA.

**Source fix:** `src/pharmacy/batch-routes.ts` now executes the Owner membership authorization check without `FOR SHARE` in **read-only** GET transactions, while retaining membership/subscription row locks on all state-changing POSTs. Actual PG18 HTTP tests found the original GET `/pharmacy/operator-candidates` returned HTTP 500: PostgreSQL forbids `SELECT FOR SHARE` in a read-only transaction. Fixed and retested. Affected GETs: lot actions, supplier lot returns, operator candidates, verification listing and verification event history. No permissions broadened.

**Test expansion:** `scripts/pharmacy-post094-pg18-qa.mjs` now tests actual isolated PostgreSQL 18 + Fastify, including:
1. Unnumbered schema presence, unique canonical stock triggers, app-role/tenant FORCE RLS and merchant approval denials.
2. Unprovenanced `IN`, unknown correction, unjustified damage, expired or missing source GRN fail closed.
3. Two real purchase/GRN source batches, exact original receipt FKs, idempotent receipt replay, FEFO invoice selling 12 from oldest + 3 newer.
4. Recall/hold zero physical delta, subsequent controlled disposal exactly one canonical DAMAGE stock decrement, overdisposal denial and retry idempotency.
5. Batch-identified supplier return from second original GRN, existing supplier AP credit, recorded-only supplier repayment, receipt replay, over-receipt denial, no fabricated bank/drawer posting.
6. Two physically returned customer events sourced to the **same original SALE**; 12 pieces assigned back to original oldest lot and 2 back to original newer lot, **quarantine only**; over-return rejected with stock rollback.
7. Independent operator REVOKED transition in immutable event history, revoked actor SALE denied; ordinary non-pharmacy checkout remains unaffected; CASHIER Owner-custody GET and POST denied.
8. Concurrent duplicate same-key HTTP verification requests produce a single pending record and stable replayed request ID; altered payload denied.

## Verified QA — this task branch, local disposable environment only

| Gate | Result | Evidence |
|---|---|---|
| Existing SQL 001–094 chain on disposable PostgreSQL 18 | **PASS** | `npm run db:migrate`: `applied=80,skipped=0,ledgerEntries=80` |
| Reapply same canonical manifest with existing checksums | **PASS** | `npm run db:migrate`: `applied=0,skipped=80,ledgerEntries=80` |
| Unnumbered post-094 proposed SQL parse/execute in disposable PG18 | **PASS** | One-time `psql -v ON_ERROR_STOP=1 -f /tmp/pharmacy_post094.sql` |
| Real PG18 original-lot, FEFO, custody, AP/refund, rollback, RLS, auth, concurrency, non-pharmacy tests | **PASS 21/21** | `node --import tsx scripts/pharmacy-post094-pg18-qa.mjs` |
| Source-only pharmacy tests | **PASS 49/49** | `npm run test:pharmacy:source` |
| Post094 source assertions | **PASS 7/7** | `node --test tests/pharmacy-post094-safety-contract.test.mjs` |
| Typecheck | **PASS** | `npm run typecheck` |
| Full exact-main combined regression | **SKIP / A00 pending** | Latest `main` contains parallel changes; no unreviewed integration |
| Numbered post-094 migration, production parity replay | **SKIP / A00 pending** | SQL remains unnumbered and disabled |
| Real independently credentialed external operator verification | **SKIP — mandatory external gate** | Local QA synthetic verification does not constitute licensed credential proof |
| DGDA/legal classes, physical merchant UAT, scanner/thermal hardware/Android production build | **SKIP — mandatory external gates** | Cannot treat synthetic test as regulatory or physical approval |
| Production activation/deployment | **SKIP / HOLD** | `ENABLE_MUS04_PHARMACY` must remain OFF; `pharmacy_global_authority.approved=false` in production |

**Execution guard:** test runner refuses all DBs except disposable localhost `127.0.0.1:55559/pharmacy_post094_qa`, requires `OZZYL_PHARMACY_POST094_DISPOSABLE_QA=1` and nonproduction NODE_ENV. Synthetic QA sets the **disposable** global pharmacy policy to true solely to exercise guards; this is not a licence, operator approval, or live release evidence.

## A00 acceptance and remaining work (do not bypass)

1. Refresh exact `origin/main`; reconcile PR #45, existing MUS integration and this task branch by reviewed per-file diffs. Avoid overwriting parallel integration work. Historical 092–094 contents/checksums must remain immutable.
2. Review the unnumbered candidate’s DDL, app role grants, `SECURITY DEFINER` ownership and `FORCE RLS`; validate every known existing medicine lot. **Do not invent historical original GRN foreign keys, original SALE sources or regulatory approvals**. Keep orphan/unprovenanced lots quarantined until independently evidenced.
3. Select the actual free next forward-only migration number; put reviewed SQL into the migration manifest. Validate both fresh 18 and pre-upgrade restored-production-copy lineage, checksum/replay, least-privileged app role, stock reconciliation, impact of concurrent checkout and recall.
4. A00 owns `web/main.tsx` navigation and mounting existing `web/retail/PharmacyCustodyPanel.tsx`; test OWNER-only UI and shared Capacitor compatibility. This branch does **not** independently alter shared navigation or create a second Android app.
5. Complete physical operator, supplier, pharmacy/damage/disposal evidence, prescription/legal class, DGDA, bank reconciliation and hardware merchant UAT. Backend flags and global authority remain disabled until authorized approvals have been independently verified.
6. Re-run affected unit/PG/HTTP tests on the **exact combined SHA**. Validate protection of ordinary non-pharmacy POS, mutual exclusion with parallel migrations, and eventual release smoke only after mandatory approvals. Record exact PASS/FAIL/SKIP and independent QA sign-off.

**Handoff classification:** technical safety QA candidate tested on disposable PG18; **A00 review required; production GO = FALSE**.
