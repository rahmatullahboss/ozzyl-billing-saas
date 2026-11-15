# A00 — Multi-Unit integration evidence and release HOLD (15 November 2026)

## Scope and source integrity

Repository: `rahmatullahboss/ozzyl-billing-saas`.
Isolated worktree/branch: `integration/a00-mus-release-review-20261115`.
Started from `origin/main` `ba4e03ef9c7cb3d5cad48a3c1b0c2845abbae7a7`.
Non-force merged foundation and all supplied MUS-01/02A/02B/03/04/QA candidate branches. Only the two shared invoice/thermal presentation overlaps required conflict resolution; strict MUS-02B immutable presentation was retained. Existing REA and main source preserved.

**This is an integration candidate, NOT the production release**. Final SHA is the commit on the branch after all gates.

## Actual source/runtime work completed

1. Reused MUS-01 full product selling-unit catalog, immutable pricing audit, owner-only profile editing, parent hierarchy and shop-specific barcodes. Added `parentUnitId` to server catalog DTO.
2. Centrally numbered and registered forward-only PostgreSQL `087_product_selling_unit_profiles.sql` and `088_invoice_selling_unit_snapshots.sql`. Invoice snapshot: shop/product/unit composite FK, exact base quantity/poisha, null legacy compatibility, immutable price/factor/identity, FORCE RLS inherited invoice and restricted app column update.
3. Reused MUS-02A authoritative selected-unit bill, tracked order, reserve, partial handover/returns, void, immutable receipt and idempotent stock writers. Kept one canonical physical balance and original finance/commission writers.
4. Added authenticated `/api/shops/:shopId/selling-units/quote` that uses original locked checkout resolver, never trusts client factor/price/wholesale. Receipt and tracked-order DTOs preserve posted `sellingQuantity`, `sellingUnitPriceMinor`, base/factor/tier/version.
5. Wired MUS-02B through the existing Web/Capacitor React Billing Counter controller: unit list, choice, server quote, price readonly, safe versioned cart line, user price-mode, selected-unit POST, browser/hardware keyboard and camera scan path, tenant/row-scoped stale response handling, historical receipt rendering, and opt-in HID custom unit barcode handling. Removed duplicate quote calls.
6. Selected-unit Hold/Resume now preserves unit ID/tier in local or durable editor draft and requires fresh per-shop unit profile/authoritative quote on restore; advanced tracked checkout passes unit ID/tier to the existing secured server writer. The re-quote and strict DTO paths have 13/13 focused tests. Coupon/loyalty combinations remain blocked pending separate finance parity proof.
7. Imported MUS-03 physical pack, multi-pack, bundle calculation/adapter candidates and MUS-04 scale, pharmacy, supplier-pack and alert planners unchanged, but **did not falsely activate** them without their missing canonical transaction joins.

## Local acceptance evidence (disposable or isolated; no live writes)

- Targeted merged MUS unit/planner/security tests: **74/74 PASS**.
- Additional custom+legacy keyboard scanner tests: **8/8 PASS**.
- MUS-02B isolated Playwright fixture: **2/2 PASS**.
- Real React/Chrome 390px Billing Counter → authenticated Fastify unit quote → bill POST → PostgreSQL 18 stock+immutable snapshot: **1/1 PASS**, via opt-in `VITE_ENABLE_MUS01_SELLING_UNITS=true` on a local isolated Vite server only.
- Fresh ephemeral PostgreSQL 18: **74 migrations applied / 0 skipped**, and repeat must yield **0 applied / 74 skipped**.
- MUS-01 isolated pg18 API/schema/RLS/price-history/populated migration: **5/5 groups PASS**.
- Independent native PostgreSQL18/Fastify combined A00 groups: **11/11 PASS**:
  1. authenticated exact server unit quote;
  2. 120 Carton +12 Box +3 PCS reduces 240→105 base, exact price snapshot;
  3. duplicate invoice replay does not re-debit;
  4. posted unit/price receipt returns original evidence;
  5. wholesale/cross-tenant/stale client price prohibited;
  6. void restores exactly 135;
  7. tracked Box+Carton reservation exactly 132;
  8. partial Box handover consumes exactly 12 and preserves carton reserve;
  9. inspected partial received return restores exactly 12, replay no double restock;
  10. concurrent last-12 checkout permits one success only, stock cannot be negative;
  11. restricted app SQL cannot rewrite posted conversion.
- Repeated `npm run typecheck` and `npm run build` successful for combined P0 source. Held-unit draft and advanced builder tests **13/13 PASS**. Android packaging `VITE_ENABLE_MUS01_SELLING_UNITS=true npm run mobile:android:sync` PASS, `mobile:android:release:preflight` PASS, and Gradle offline `:app:testDebugUnitTest :app:assembleDebug` PASS (internal QA only, native hardware not tested). New Android v1.2.5 versionCode 8 also handles custom unit barcode Code128 with server-scoped read-only lookup; box price is counted once per box, while stock needs exact 12 base units. Native scanner Web tests 8/8 PASS. Supersedes previous v1.2.4 QA.

All PG actions above target a dedicated ephemeral PG18 Docker container on loopback port 55499, with passwordless QA-only login, and scripts hard-reject other ports/roles/environment. Runtime flags in live production remain unchanged. No GitHub Actions/CI.

## Mandatory unresolved HOLD

- **P0 remaining UI/finance:** selected-unit editor/advanced cart serialization now implemented; selected-unit browser Hold/Restore user journey and real-credit UI not yet certified end-to-end. Coupon/loyalty/tax/commission combinations require explicit writer parity; selected-unit coupon/loyalty still fail closed. Android/Capacitor physical scan, 203-DPI printer, QR quiet-zone and shop UAT unavailable. QA debug APK v1.2.4 (versionCode 7) packages shared Web source but does not certify real device or server deployment.
- **P1 physical pack & mixed bundle:** MUS-03 pure and mocked adapters are imported but no final 089/090 numbered schema, event RLS/grants, multi-level physical allocation integration, stock-writer consistency across purchase/sales/reserve/return/adjustment, persisted versioned bundle component snapshots or actual bundle checkout/delivery/refund native PG18 proofs. Do NOT activate; `OZZYL_SMART_PACK_ENABLED` is unrelated.
- **P2 advanced:** scale PLU, pharmacy FEFO, supplier pack and unit threshold planners are imported, not actually mounted on protected API/checkout/lot/GRN transactions, no 091 migration if required, no native scale/printer/DGDA evidence.
- Independent QA must review **this exact combined implementation commit**, updated effective app-role grants, forward/replay with populated synthetic migrations, concurrent selected-unit credit/return and financial combinations, and production clone rehearsal.
- Production migration/activation additionally requires read-only evidence of latest successful paired scheduled encrypted PostgreSQL + private-media R2 backup and prior independent restore. A read-only release preflight found **15-Nov 03:25 UTC auto-backup FAILED at disposable restore missing role**. Fixed the actual scheduled backup operator in independent branch `fix/backup-disposable-domain-role-20261115` (commit `4982c7f`), restoring `ozzyl_domain_control_writer` NOLOGIN role in isolated restore. Independently restored the 15-Nov encrypted archive, then performed one incident-recovery run of the canonical R2 DB+media verifier: **15-Nov 04:22:44 UTC paired R2 encrypted DB and private-media checksums + isolated restore PASS**, media objects 1, active references 1. Latest read-only backup gate is **FRESH_DB_MEDIA_RESTORE_MARKER PASS**. Other incomplete P1/P2 release gates still HOLD.

## Release decision

**PRODUCTION HOLD.** Do not merge this candidate to `main`, apply migrations to live PG, enable `VITE_ENABLE_MUS01_SELLING_UNITS` in live Web/Android, restart live POS, or report the entire MUS feature complete. This release gate is independent of successful local P0 tests. The branch is a preserved reviewed candidate for completing the outstanding work.
