# POSNEXT-03 — Cash Refund privilege remediation (implementation-only)

**Date:** 2026-11-09, Asia/Dhaka  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Exact base:** `ee38f587b046115a6038f28d2c3906eb30868888`  
**Task branch:** `task/pos-agent03-refund-privilege-fix-20261109`  
**Role:** implementation and local QA only. A00 is sole reviewer/integrator/releaser.  
**Decision:** `READY_FOR_COORDINATOR_REVIEW`; no main merge, production SQL or deployment.

## Vulnerability and threat boundary

The original candidate 038 granted the shared `ozzyl_app` role EXECUTE on
`SECURITY DEFINER confirm_physical_cash_refund(...p_actor...)`.
This made arbitrary SQL under `ozzyl_app` capable of forging an active Owner UUID
and changing the untrusted `app.shop_id` transaction GUC. The HTTP role check
alone did not protect the privileged SQL capability.

Candidate remediation:
1. Define `ozzyl_cash_refund_executor` as a NOLOGIN/NOSUPERUSER/NOBYPASSRLS
   PostgreSQL group role, fail closed if an unsafe preexisting role is found
   or `ozzyl_app` belongs to that group.
2. Explicitly REVOKE EXECUTE on the payout and Owner-lock functions from
   PUBLIC and `ozzyl_app`; GRANT only to the isolated executor group.
3. The server's `CASH_REFUND_DATABASE_URL` uses a separate DBA-provisioned
   unprivileged LOGIN that is a member of the executor group; never share its
   credentials with `DATABASE_URL`, the browser, or general SQL execution.
   The application checks that this LOGIN is not the generic app/owner,
   targets the exact same database endpoint and DB, is not superuser/BYPASSRLS/
   CREATEROLE, and holds inherited executor privileges. If missing, payout
   **fails closed** (HTTP 503); no fallback to owner/general pool.
4. `assert_cash_refund_owner(shop,actor)` validates membership and subscription
   with `FOR SHARE` inside the *same* payout transaction; only the executor
   can invoke it. The dedicated login receives **no direct membership/shop
   SELECT or UPDATE** just to perform the lock.
5. Within that same executor connection/BEGIN/COMMIT: lock Owner, claim and
   lock the independent idempotency row, lock original refund, lock OPEN shift,
   check exact drawer balance, insert immutable physical evidence + exactly
   sourced CASH_REFUND drawer event + audit, then save idempotent response.
   Rollback covers every financial record. No second pool is used inside the
   transaction: the entire POST runs against one dedicated pool connection.
   Recorded-only refunds never automatically debit cash.

**Threat model:** Arbitrary SQL under the *generic* `ozzyl_app` DB credential,
even given real Owner UUIDs and writeable GUC, has no executor membership or
function EXECUTE permission, cannot SET ROLE and cannot read the independent
executor LOGIN password. This does **not** defend against a breach of the
dedicated executor credential or complete server-side code execution. Keep that
credential isolated from generic query consoles, logs, client bundles and
untrusted SQL paths; rotate upon compromise. HTTP authentication/CSRF/membership
checks remain mandatory and are independently revalidated under lock.

## Safe credential provisioning (DBA/A00 only; NOT performed on production)

After A00 verifies that the candidate 038 checksum has **never** been applied
in any persistent ledger and formally approves the migration, the authorized
DBA must create one private LOGIN, e.g. (illustrative, not executable with a
literal placeholder password):

```sql
-- DBA session only; supply a high-entropy password through secret management.
CREATE ROLE ozzyl_refund_payout_login LOGIN INHERIT
  NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
-- Provision its secret out-of-band, not from committed SQL or shell history.
GRANT ozzyl_cash_refund_executor TO ozzyl_refund_payout_login;
```

Set `CASH_REFUND_DATABASE_URL` only in the restricted API server secret store,
using that role's credentials and the *same host, port and database* as
`DATABASE_URL`. The two credentials must differ. Verify that the generic
`ozzyl_app` lacks group membership and both privileged function EXECUTE
permissions; the dedicated login must lack SUPERUSER/BYPASSRLS and direct
financial-evidence DML. Do not enable the payout endpoint with unverified
provisioning. Separate connection adds up to 2 pool slots; cap database
connection budgets accordingly. Restart/reload the application only within
an A00-approved release.

## Migration checksum and persistent-ledger HOLD

`038_physical_cash_refund_evidence.sql` is an **unmerged candidate only**,
according to the coordinator review and current remote `main`
`ab8df8bcef2692f4a9b188c126c77ea268686410`; older 001–037,
including deployed canonical 031, are **unchanged**.

- Original 038 SHA-256: `b8b11ccd72169fbc568431aab4e64452c6910b2c15509c7391b93556411fa899`
- Revised 038 SHA-256: `861bf493c9f9e6f99114c0b22056272ee5c93b2841988bb5aaeeaafec8eb3415`

The migrator refuses to replay modified already-recorded SQL with
`MIGRATION_CHECKSUM_MISMATCH`. **If ANY non-disposable/persistent ledger has
already applied old 038, this edited candidate must NOT be applied to that
database.** A00 must assign an additive next migration and review compatibility;
this task does not assume approval or a new number. No persistent DB was queried
or mutated to establish 038 absence.

## Local test evidence

Commands, against task-owned isolated local checkout (shared existing
dependency cache; no GitHub CI or production access):

- `node --import tsx scripts/verify-purchase-receiving-qa.mjs`:
  clean PostgreSQL 18 migration 34 applied, replay 0 applied/34 skipped;
  G01/G03/refund/supplier/tenant suites **54 tests: 52 PASS, 0 FAIL, 2 SKIP**.
  Skips are intentional opt-in R10 browser and specialized suites, *not PASS*.
- `POSNEXT03_BROWSER=1 node --import tsx scripts/verify-purchase-receiving-qa.mjs`:
  same 52/0/2 + Chrome Playwright `cash-shift.spec.ts` **1 PASS**,
  covering Owner handout and shift close.
- `node --import tsx --test tests/pos-next-migration-collision.test.ts tests/cash-refund-payout-contract.test.ts`:
  **8 PASS, 0 FAIL, 0 SKIP**.
- `npx tsc --noEmit` and `npm run build`: PASS.
- Both runs printed `G01_QA_DB_DROPPED` and
  `G03_DISPOSABLE_EXECUTOR_LOGIN_DROPPED`. No test-owned PostgreSQL
  database/login was retained.

Security negative test uses real `ozzyl_app` SQL connection:
`pg_has_role(...executor...,'MEMBER')=false`,
`has_function_privilege(...confirm...,'EXECUTE')=false`;
`SET ROLE`, `pg_authid` password read and forged function calls with a
legitimate Owner, a foreign Owner, same/cross-shop GUC all fail. No payout
evidence count increases. App and executor have no direct payout
INSERT/UPDATE/DELETE; executor cannot directly read shops/memberships.
Owner HTTP payout, same-key replay, different-key race, insufficient drawer,
CLOSED shift, source eligibility, exact amount, tenant isolation, immutable
events/source and rollback tested in the same disposable PG18 run.

Original source had an explicit app-role GRANT to the vulnerable function.
That is source-level pre-fix evidence; the malicious pre-fix payout was not
executed against any persistent or production database.

## Files and coordination

Task-owned changes: 038 SQL, `src/db.ts`, `src/config.ts`,
`src/retail/cash-refund-payout-routes.ts`, focused refund API/contract tests,
the scoped `verify-purchase-receiving-qa.mjs` disposable runner and this
handoff. No edits to `src/app.ts`, `web/main.tsx`, shared generic browser
harnesses, old migrations 001–037, invoice/payment/refund originals or
production environment. No CI, PR, merge, deploy or migration in production.

A00 must independently verify persistent ledger status, role/provisioning
plan, authorization boundary under server threat model, full combined SHA
QA, restored production-data upgrade and recovery gates before GO.
