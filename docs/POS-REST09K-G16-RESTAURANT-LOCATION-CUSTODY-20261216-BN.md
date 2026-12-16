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

## Verified Production release — 16 December 2026

**SQL Migration 350 AND PATCH-ONLY API BOTH LIVE VERIFIED**. [PR #191](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/191) merged at Main `dc06587a911ca8815ec30c45ebd896722d08ee31`.

### SQL350
- Guarded, explicit Production preflight `REST09K_SQL350_PREFLIGHT_PASS`: verified every one of the **335** preceding original migration SHA256 checksums and ordered manifest, source SQL byte-parity with Main, current encrypted paired R2 Backup/Restore freshness, healthy App and Database, G16 runtime OFF and **0** ACTIVE G16 Shops.
- Single-transaction, original migration advisory-lock plus exact SHA-ledger guarded application: **`REST09K_SQL350_PRODUCTION_LIVE_VERIFIED`**, PostgreSQL migration history **336/336**, applied one migration. Original Invoice, Payment, GL Journal, Stock Movement, Refund, Restaurant Batch and Shop authority row counts unchanged.
- The original `ozzyl_g16_executor` remains NOLOGIN; the only new privilege is `SELECT(shop_id,source_location_id)` on FORCE-RLS-protected `restaurant_preparation_batches`. Verified executor `SELECT`: **true/true**; executor Prepared Batch INSERT and Invoice Payment UPDATE: **false/false**. No credential provisioned or exposed.
- Original App and PostgreSQL containers were unchanged during SQL rollout. Audit receipt on authorized pcare: `/data/pos/ozzyl-billing-production/logs/rest09k-sql350-release-20261216.log`.

### Backend-only image
- Previous Production image `ozzyl-billing:rest09i-web-79a168-20261216`. Newly pinned image **`ozzyl-billing:rest09k-custody-dc065-20261216`**, with `org.ozzyl.rest09k.backend_source_sha=dc06587a911ca8815ec30c45ebd896722d08ee31`.
- **Exact compiled artifact diff** checked against the old image before the release: server bundle changed **only by the approved Restaurant custody allowlist insertion (213 bytes)**; migrator bundle changed **only by the SQL350 manifest filename (62 bytes)**; new SQL350 source SHA verified; existing Web bundle identical. Concurrent GL/Finance preview development was **not** included.
- Guarded `REST09K_API_ONLY_PREFLIGHT_PASS`: all existing **141 Compose overlays**, PostgreSQL configuration hash, original runtime Env, rootfs/mount security, Backup/Restore freshness and previous financial/stock rows intact.
- Guarded App-only cutover returned **`REST09K_API_ONLY_PRODUCTION_LIVE_VERIFIED`**, healthy and `/api/ready` HTTP 200; final **142 Compose overlays**, existing PostgreSQL container never restarted, no rollback required. Anonymous Menu and Restaurant finance authority requests still denied.
- Post-release independent readback: **336/336**, eight existing Shops, 0 Restaurant enabled, 0 Restaurant Tickets, 0 Finance Activation Events, 0 enabled Prepared/Refund Shop authorities. Restricted G16 SELECT/INSERT permissions exactly as intended. Paired encrypted DB+private-media Restore evidence still PASS (UTC marker `2026-12-16T03:25:02.094Z`). Local disposable PG18 QA container was stopped.
- App-only release audit receipt on authorized pcare: `/data/pos/ozzyl-billing-production/logs/rest09k-dc065-api-release-20261216.log`.

**Production acceptance remains `REST09_MERCHANT_UAT_HOLD`, NOT GO.** Global G16 runtime and opening activation are OFF, G16 dedicated LOGIN member and `G16_DATABASE_URL` are absent, and no real authorized Restaurant has published Menu/Recipe, confirmed physical Stock, GL chart or genuine ticket/payment evidence. SQL350 / API source parity addresses only the previously failing custody guard. It does not activate location writers or authorize a fictitious commercial transaction. A separate dedicated executor/security release and legitimate merchant-operated UAT are still required.
