# COM-02 Production Migration & Runtime Status — 7 December 2026 (Bangladesh)

**Status: SQL277 LIVE / Dealer Settings runtime NOT YET LIVE. Do not conflate database migration with program activation, earning or payout.**

## Scope and provenance
- Main source implementation: [7c48363](https://github.com/rahmatullahboss/ozzyl-billing-saas/commit/7c48363c211b82ac0e28082dc0260119c35ff52e), settings engine/UI, restricted routes, versioned policy, canonical migration 277.
- Current-source release wiring: [7c48363](https://github.com/rahmatullahboss/ozzyl-billing-saas/commit/7c48363c211b82ac0e28082dc0260119c35ff52e). Exact current live base: `85af031053f23e65e8eaf084639ada963c470487`.
- Isolated release branch `release/com02-live-overlay-20261207`: scoped image source `5b7c9952f5ba0b45a8381075c01ad6e107d6dddb`; overlay/document revision `6a406a4b`. Does not bring unrelated newer GL code into current runtime.
- Scoped image built on pcare: `ozzyl-billing:com02-settings-5b7c9952`, code revision label pinned to `5b7c9952...`, G07/G08 build labels true, inherited exact current live runtime base.

## Verified local release QA
- Isolated source: `npm ci --offline --ignore-scripts`, `npm run typecheck` PASS, `VITE_ENABLE_G07_CYCLE_COUNT=true VITE_ENABLE_G08_PRODUCT_VARIANTS=true npm run build` PASS.
- Focused dealer policy, schema, DB-target, auth and fail-closed tests **23/23 PASS**.
- Isolated PG18 canonical migration fresh **263/263 apply PASS**, **263/263 replay PASS**, restricted nonowner login and genuine full-app Fastify HTTP (admin capability, 401/403, Settings GET/POST, CAS, preview, session revocation) PASS.
- Isolated browser Settings QA from earlier exact feature source **2/2 PASS** (360 px, 12.5% policy, exact request retry, readback, preview and unavailable fail-closed).
- Existing 65 Compose overlays + new app overlay dry-run: **exact image and two Dealer environment fields only**, all others unchanged. Separate migration-only overlay dry-run: only `services.migrate.image` changes. No accidental migration/app builds or new network in either config diff.

## Verified production receipt
- Existing app image remains `ozzyl-billing:ops01-systemwide-85af031053f2` and healthy. PostgreSQL18 container healthy and not restarted by COM-02 migration. System-wide G07/G08 `ALL_SHOPS` retained.
- Database prior to migration: **262 recorded migrations**, SQL277 absent, `ozzyl_dealer_platform` NOLOGIN group present but no dedicated runtime LOGIN. Existing production dealer/contract/attribution/commission preview/manual SaaS receipt counts **0**.
- The scheduled **7 December** offsite backup initially failed at `DATABASE_R2_PUT`, leaving last certified backup from December 6. A **new 7 December paired encrypted PostgreSQL + private-media R2 backup** passed download checksum and isolated restore. Canonical log was updated with true success receipt; freshness checker returned `FRESH_DB_MEDIA_RESTORE_MARKER`, latest `2026-12-07T16:28:31.706Z`, 1 media object / 1 active reference.
- Canonical production migration ran via existing Compose migrator with only migration image overridden. Receipt: `COM02_PRODUCTION_SQL277_CANONICAL_MIGRATION_PASS`; **one forward migration**, **263 total**, policy table exists. App and PostgreSQL containers unchanged/restarted=false.
- Post-migration readback: **263 migrations, policy table present, policy rows 0, dealers 0, commission previews 0**. No synthetic merchant/user, money entry, payout or trial was created.
- A credential setup attempt halted on the symlink guard: `/data/pos/ozzyl-billing-production/.env.production` points to a separate protected canonical target. Subsequent secure provision action was not completed. **No new Dealer runtime login**, no activation overlay deployed, no service restart. Never claim settings are live.

## Remaining COM-02 and commercial work
1. Provision independently restricted `ozzyl_dealer_commission_runtime` LOGIN with group membership `ozzyl_dealer_platform` and **no** superuser/bypassRLS/CREATEROLE/CREATEDB or direct policy table DML. Save credential only in canonical owner-controlled protected environment store (do not paste into chat or Git); protected env must remain mode 0600. Do not reuse POS app, migrator owner, cash-refund or existing control-writer credentials.
2. Deploy scoped app overlay from release branch with `DEALER_PLATFORM_ENABLED=true` and separately stored `DEALER_DATABASE_URL`. Compare all existing Compose fields and require only app image + two settings differences; preserve G07/G08. Verify actual authenticated Super Admin capability/Settings, guest 401/403, backend 200, no public intake/Dealer portal/financial posting. Roll back app image if unhealthy, leave additive SQL277 intact.
3. Contract amendments and compatibility with existing fixed-50% signed terms, trustworthy plan/group mapping, actual verified receipt-to-commission accrual with immutable policy snapshot, refunds/corrections and authorized manual payout (then optional provider payout) remain separate uncompleted workflows. **Do not turn a mere eligibility preview into a payable** and do not claim external PSP/bKash/Nagad settlement without verified provider evidence.
4. COM-01 subscription plans/pricing/renewal, PAY-01 provider QR, OFF-01 safe connected/offline cash sale, TAX-01 applicable VAT and optional specialty features are also not complete; use the same existing codebase and Master Tracker IDs.

## Operator-safe release conditions
Only use the canonical protected production environment and the release branch. Preserve SQL001–276 hashes; SQL277 must not be edited after production admission. No production database cleanup or retroactive adjustments, no new payment authority and no duplicate Dealer module. This source/document receipt does **not** authorize representing the larger commercial program as complete.
