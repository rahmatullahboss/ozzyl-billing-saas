# OPS-01 — G07/G08 Owner Settings, audited opt-in and SQL275

**Date:** 2026-12-06. **Base:** Main initially `c1d5067f`, reconciled with parallel GL05Y Main source, which owns immutable SQL274. **New file:** `sql/275_inventory_owner_module_preference.sql`. This is an Owner Settings implementation and isolated acceptance report, **not** a claim of Production activation or a merchant physical-stock UAT.

## 1. Reused implementation and authority

- Existing **Settings → Commerce capabilities** UI, authenticated shop session, PostgreSQL-scoped transactions and **restricted Commerce capability writer** are reused. New inventory section in `web/AccountSettings.tsx` and `web/InventoryOwnerModuleSettings.tsx` uses existing CSS/Bangla/English. No second checkout, auth system, stock writer, accounting ledger or Android app.
- Existing G07/G08 route code and operator allowlists remain separate. **Actual availability requires all three**: global G07/G08 backend switch + explicit operator shop UUID allowlist + that shop Owner's persisted opt-in. It must additionally pass session/role/subscription/RLS and existing stock/variant transaction rules. With schema absent, actor revoked, writer missing, invalid idempotency or stale version, fail closed.
- Forward-only SQL275 defines `inventory_shop_module_preferences`, `inventory_shop_module_events`, `inventory_shop_module_commands`, all tenant-scoped and FORCE RLS. The events and commands are immutable, and setting history is versioned. Public and ordinary `ozzyl_app` get **zero** direct activation writes or command EXECUTE.
- `inventory_set_shop_module` is a SECURITY DEFINER command callable only through the **existing** restricted `ozzyl_commerce_capability_writer` membership, with authenticated caller ID rechecked against active OWNER membership and shop subscription within a serialized PostgreSQL transaction. CAS `expectedVersion`, exact idempotency payload hash and retained retry receipt prevent duplicate or conflicting changes.
- `inventory_shop_module_active` performs a shop-scoped, default-OFF read. For new G07/G08 stock/variant writes it locks the existing preference record in the same transaction, so revocation and stock write cannot silently race. It does not change canonical original money or stock writers. Cashier and foreign Owner are denied. No changes to immutable 101, 068, 069 or GL05Y SQL274.

## 2. API, UI and production gate

| Surface | Contract |
|---|---|
| `GET /api/shops/:shopId/inventory/pilot-modules/settings` | Owner-only, no-store, `schemaReady`, `writerConfigured`, module ID/name/preferred state/version/operator eligibility/available |
| `GET /api/shops/:shopId/inventory/pilot-modules/settings/history` | Owner-only, no-store, immutable history |
| `PUT /api/shops/:shopId/inventory/pilot-modules/settings/:module` | Owner with active subscription, reason 8–300 characters, idempotency key, expected version, operator eligibility on enable and restricted writer; server-side Owner recheck |
| Existing `GET /inventory/pilot-modules` and G07/G08 routes | Only positive operator allowlist **and** persisted Owner opt-in unlock availability; write transaction additionally locks preference |
| Owner Settings UI | Two independent toggles, reason, pending/error, safe same-key retry, audit/version readback, BN/EN, mobile. Missing writer disables toggles; no false success claim |

**Current Production boundary at observation:** running healthy GL05Y image `719db31a0e0aea75a00308a666d8d94bed834058`, canonical **260 migrations**, SQL274 installed, SQL275 **not** installed. `COMMERCE_CAPABILITY_DATABASE_URL` is **not** configured in the HTTP application. Read-only Production role census: `ozzyl_commerce_capability_writer` exists (**1 role**), but has **0 login members**; ordinary `ozzyl_app` is correctly **not** a member. A narrowly privileged login and protected credential remain required before any Owner preference can be saved. G07/G08 flags remain OFF and anonymous module routes 404. The updated read-only OPS07 probe returns `G07_G08_PRODUCTION_DISABLED_CONFIRMED` on 260 installed migrations. This report/merge does not authorize SQL275 admission, credential creation or shop activation.

## 3. Source-pinned targeted QA — isolated only

| Verification | Result |
|---|---|
| New isolated PostgreSQL18.6 + current GL05Y 274 + new Owner 275 | **261/261 migrations applied PASS**; 2nd run **0 new / 261 skipped** |
| New Owner Settings real PostgreSQL/API integration | **1/1 PASS**: role/RLS privileges, foreign/cashier/anonymous denial, default-off, Owner authorization, CAS 409, same-key replay 200, conflicting-key 409, enable/disable affects G07/G08 route access, immutable audit |
| Ordinary app role direct activation DML and SQL command | **Both denied** in real PostgreSQL; negative assertions PASS |
| Reused G07+G08 PG18/Fastify suites | **5/5 PASS** after strictly disposable test-only Owner preference seeding: count, variants, common stock revision, receiving concurrency, two-tenant |
| Reused real Chromium PG18 UI suites | **4/4 PASS**: existing count, variants, pagination, pilot visibility |
| New Owner Settings browser mock | **1/1 PASS**: 390px BN screen, writer-missing disables, failed save keeps OFF, retry same idempotency key, exactly one event and no horizontal overflow |
| Existing pilot gate unit | **6/6 PASS**, no wildcard in Production |
| Reusable OPS07 read-only live policy unit | **7/7 PASS** at 259/260/261, real 260 live probe disabled-confirmed |
| TypeScript typecheck and full shared React/Fastify build | **PASS** |
| Parallel schema conflict | Originally proposed 274 collided with GL05Y; safely renumbered **275**, GL05Y 274 preserved, no historical SQL rewritten |

For the recurring disposable QA suite, global-role SQL from a previous run cannot be replayed into another database on the **same** PostgreSQL cluster; an initial browser run correctly failed `A00_PHARMACY_PRIVATE_ROLE_ALREADY_EXISTS`. The QA container was then replaced with a **fresh cluster**, and all 261 migrations and Chromium tests passed, without bypassing the guard. Both disposable QA containers are separate from Production.

## 4. Remaining actions — not a new release blocker

1. **Source integration:** reconcile latest Main, run scoped coordination preflight, non-force merge implementation, test and this report. Do not overwrite GL05Y source or Production migration.
2. **Production SQL275:** only after exact current Main/source checksum and GL05Y SQL274 installed ledger verification, use canonical guarded migrator and existing rollback readiness; check FORCE RLS and privilege readback.
3. **Restricted writer provisioning:** reuse authorized existing Commerce capability writer role and secure operator custody; **do not** put privileged owner DB URL in the app. Configure the separate restricted `COMMERCE_CAPABILITY_DATABASE_URL` safely, and verify against generic app/other-shop forgery. Until it exists, Owner UI remains disabled.
4. **Activation:** choose actual shop UUID(s), build source-pinned Vite flags and runtime backend flags together, confirm Owner preference on the approved shop, non-pilot shop/cashier/foreign-shop denial and real merchant E2E. Keep all shops OFF by default.
5. **Physical/native:** scanner, printer, signed Android use and actual inventory counts are outside this local browser acceptance.

**Status:** owner preference implementation **VERIFIED_LOCAL**, not Production LIVE; shop activation and restricted writer custody still pending. Update the [single POS Master Tracker](POS-MASTER-TRACKER-BN.md), and keep [Issue #28](https://github.com/rahmatullahboss/ozzyl-billing-saas/issues/28) open until the actual pilot is observed. No merchant money/stock or Production data were changed by these local tests.
