# REST-09K — G16 Location Custody / Restaurant Prepared Batch Source — 16 Dec 2026

## Bug found on current Main + real PostgreSQL 18
The original G16 opening/custody safety control was implemented before Restaurant Prepared Batches acquired a tenant-scoped Foreign Key to `inventory_locations(shop_id,id)`. Migration `343_restaurant_preparation_source_evidence.sql` adds `restaurant_preparation_batches.source_location_id`. Existing `g16SetLocationActiveTx` performs a **fail-closed scan of every location-referencing foreign key**, but the approved `certifiedSources` set lacked `restaurant_preparation_batches:source_location_id`. The restricted `ozzyl_g16_executor` also lacked column SELECT privileges on this table.

The effect was reproduced on an **actual local, disposable PostgreSQL 18.6 with all 335 previous migrations**: first **38 native G16 PG18/real Fastify HTTP tests PASS**, then an attempt to deactivate a genuinely empty synthetic source location returned HTTP **409 `G16_LOCATION_CUSTODY_CHECK_NOT_CERTIFIED`**. This was not a reason to weaken the unknown-reference safety rule: a Restaurant batch's historical custody must prevent closure of its source location.

## Narrow fix
1. `src/branch/g16-authority.ts` adds **one** new recognized dependency, `restaurant_preparation_batches:source_location_id`. All pre-existing security assertions remain: unknown FKs, missing privilege, weak RLS or historical references continue to block location deactivation.
2. Forward migration **`350_g16_restaurant_preparation_location_custody_read.sql`**, after exact manifest 349, verifies FORCE RLS + tenant-scoped policy, the exact Shop+Location composite FK, and the original non-login, non-superuser, non-BYPASSRLS `ozzyl_g16_executor`. Only then it grants **`SELECT(shop_id,source_location_id)`** on `restaurant_preparation_batches` to that restricted group role. **No INSERT, UPDATE, DELETE, account provisioning, generic `ozzyl_app` grant, stock, invoice, payment or finance writer.**
3. `scripts/g16-pg18-runtime-qa.ts` adds a new real-PG acceptance asserting the actual FK, FORCE RLS, scoped two-column SELECT and rejection of Prepared Batch INSERT and Payment UPDATE by the dedicated G16 executor.
4. REST09's authenticated PG18 HTTP test updates its expected manifest to 336 / migration 350; existing Owner activation/KOT/Refund test identities and business rules unchanged.
5. REST09J's fail-closed aggregate Merchant UAT gate now requires **at least 336 migrations** for a G16 release candidate (but will *never* automatically certify real Merchant UAT based only on positive counts).

## Verification (isolated, no Production mutation)
- Official ephemeral Docker PostgreSQL 18.6, local loopback-only, **336/336 canonical migration apply PASS**.
- **40/40 native G16 PostgreSQL and real Fastify HTTP tests PASS**, including forced cross-Shop RLS, cash/GL security, real stock transfers/returns, concurrent sale vs transfer, source accounting and Owner/Cashier access, formerly failing empty Location lifecycle, and the new least-privilege Restaurant custody assertion.
- **135/135 targeted G16 Opening/stock/reconciliation/Restaurant checkout unit tests PASS**.
- **10/10 pure G16 custody + REST09J decision contract tests PASS**.
- **REST09D/F full authenticated, two-Shop synthetic PostgreSQL18 HTTP source flow PASS** on 336 schema: Catalog ID→Ticket→immutable KOT Recipe Evidence and exact replay; Owner activation security; one recorded-only Refund/GL/Receipt and no raw Ingredient restock.
- Complete TypeScript `npm run typecheck` and Web + Fastify `npm run build` PASS.

## Independent remaining Production release blockers
As of latest read-only Production audit, App REST09I is Healthy, PostgreSQL schema **335**, eight existing GENERAL Shops and no Restaurant/G16 ACTIVE Shop. The global `OZZYL_G16_RUNTIME_ENABLED` and `OZZYL_G16_OPENING_ACTIVATION_ENABLED` are OFF. Production lacks `G16_DATABASE_URL` and **no eligible dedicated LOGIN member of the `ozzyl_g16_executor` group** exists. The group itself is intentionally **NOLOGIN**, and existing Finance/Stock RLS must not be bypassed.

The narrow SQL grant and code fix **do not** resolve the independent secure G16 executor provisioning, historical custody reconciliation/physical stock evidence, independent cutover acceptance or legitimate Merchant setup. A general “complete” directive is not permission to invent credentials, enable a global inventory/finance write path without replay evidence or forge live Shop orders. A guarded, additive migration rollout may be performed separately after Production source/hash/backup proof; **do not claim it is live until independently verified**.

Real Restaurant merchant-operated Production UAT must remain **HOLD** until G16 independent release and authorized real-merchant transaction with verified KOT, Location Stock, COGS, Invoice/Payment and GL. Recorded-only Refund is not an external cash/bank/mobile transfer.
