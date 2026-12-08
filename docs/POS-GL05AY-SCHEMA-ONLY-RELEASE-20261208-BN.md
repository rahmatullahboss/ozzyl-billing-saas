# GL-05AY — Restricted GRN/AP Engine Schema-Only Release

**Date:** 2026-12-08  
**Current state:** **LIVE VERIFIED — RESTRICTED SCHEMA ONLY / NO APP WRITER**.  
**Source/Main commit:** `3b24ea45f632804ac6b68f8ab115da409e698ba2`.  
**Production before schema:** image `ozzyl-billing:gl05ax-owner-ap-config-only-20261208` healthy; canonical ledger **272** (through SQL286).  
**Migration candidate:** `ozzyl-billing:gl05ay-restricted-grn-ap-engine-20261208`, based on the **exact GL05AX live image**.  
**Operator checkout:** `/data/pos/pos-gl05ay-schema-release-20261208`.

## Strict migration scope

This release adds **only** SQL287 `g17_post_verified_purchase_ap_engine(uuid,uuid)` as a *migration-owner-only* restricted function. The candidate Dockerfile copies just `dist/server/migrate.js` (new 273-file manifest) and SQL287 into the immutable live-image parent; no web/api server code, environment variable, Compose app image, supplier payment, inventory, receivable, invoice or journal source writer is modified. Neither `ozzyl_app` nor a regular Cashier/Owner web request receives EXECUTE privileges on the new PostgreSQL function. The database migration **does not call** the function and makes no merchant journals.

Prior evidence: real disposable PostgreSQL18 complete canonical **273/273 apply + no-op replay PASS**, synthetic balanced physical GRN/AP journal, original source digest, audited receipt and exact replay, simultaneous first posting atomic single writer; denial for forged/missing physical/AP, stale mapping, incorrect Chart revision, closed period, recorded settlement, revoked and cross-shop/cashier principals. Retained 10/10 GL05AU/GL05AW source units, 22/22 GL05AV/AU Chromium and 13/13 Chart/GL05AX Chromium acceptance. This does **not** certify a merchant's actual supplier invoice or paid bank event.

## Release exact checks

`node scripts/gl05ay-live-preflight.mjs` is read-only and must print `GL05AY_RESTRICTED_SCHEMA_PREFLIGHT_PASS`:
- Current GL05AX production image healthy and PostgreSQL container healthy, 78 existing Compose overlays present.
- The **only** projected Compose difference is the `migrate` image; no app service/image/env change.
- Existing G07/G08 ALL_SHOPS, G12/G15 opt-in, COM02 CP79 audit flag and public Dealer application OFF preserved.
- Production migration receipts **272**, exact SQL286 checksum matches source, SQL287 absent, function not yet installed. New candidate SQL287 file hash matches **within Docker image**.
- Current offsite encrypted production DB + private-media checksum and isolated restore marker passes the existing 12-hour admission age bound, plus healthy `/api/ready`.

`GL05AY_SCHEMA_RELEASE=YES node scripts/gl05ay-live-migrate.mjs` requires the same fresh preflight and uses only the current canonical Compose `migrate` service with `gl05ay-restricted-migrate.yml`; verifies a **single new forward-only SQL287** receipt 272→273 and checksum, security definer, `ozzyl_app` EXECUTE/Journal INSERT/SELECT denied, FORCE RLS maintained, same app and DB container IDs, unchanged financial row counts. **No function invocation, journal write or app cutover.** There is no automatic rollback for a committed migration; on failure stop and investigate, do not delete history or force reset.

## Architectural limitation

Installation of this restricted engine is not permission to run it against merchant data. Only phase-1 authenticated, complete, ordinary PCS received/purchased and no recorded supplier adjustment is eligible **in isolated QA**. Actual merchant Owner UAT, partial/mixed GRN cost, independently verified bank/payout, supplier payment and return/refund compensating journals, and full Inventory Asset parity are **not** complete. GL05AW remains **NO_GO** even after installation. Source-specific runtime command/review and protected finance permission (GL-05AZ) require independent acceptance before activation.

**Retain operator checkout and prior GL05AX image**; existing Compose config references those worktrees. No destructive cleanup.

## Actual production migration receipt — 2026-12-08

- Operator release artifacts merged non-force Main `f0f0876091f2dd276fbdb5b7017f7d4d40a78472`.
- Fresh preflight status **`GL05AY_RESTRICTED_SCHEMA_PREFLIGHT_PASS`**: healthy GL05AX production image; **78** previous Compose overlays, migrator image only difference; canonical SQL286 history **272**; no installed SQL287 before cutover; source/isolated Docker SQL287 SHA256 `e53afd999ca9db8c0ffb77dcc4ef727ee1a4352102675fa1db41c37a75c116b1`, paired encrypted DB and private-media restore marker freshness 7.85 h, existing G07/G08, G12/G15, CP79 configuration preserved.
- Executed **`GL05AY_SCHEMA_RELEASE=YES node scripts/gl05ay-live-migrate.mjs`**: **`GL05AY_SQL287_RESTRICTED_SCHEMA_RELEASE_PASS`** (exit 0). The existing canonical migration service applied one forward-only SQL287 receipt, canonical count **272 → 273**, exact checksum verified.
- PostgreSQL now exposes `g17_post_verified_purchase_ap_engine(uuid,uuid)` under migration-owner-only SECURITY DEFINER. Runtime `ozzyl_app` EXECUTE denied; generic journal INSERT/SELECT denied, FORCE RLS true. Independent live query: **zero** posted merchant GL journals and **zero** source audit journal rows. Merchant Purchase Receipts, AP, payments, returns and mapping counts unchanged by migration. Live app remained **`ozzyl-billing:gl05ax-owner-ap-config-only-20261208` healthy**, `/api/ready` HTTP 200 and database/app container identities unchanged. No application/web deployment needed.
- After SQL287, independent GL05AW audit (schema 273) correctly returns **`NO_GO`** (exit 2), detecting the named restricted function but refusing to infer that AP posting is approved, AP journal coverage exists or bank payments are attested. The auditor pattern refinement is in Main `d4cba95e45` and its existing 6/6 safety unit tests remain PASS.
- **No merchant financial transaction or journal posting was performed in Production**. All positive journal/atomic replay tests use separately destroyed disposable PostgreSQL18 QA.
- Keep `/data/pos/pos-gl05ay-schema-release-20261208` release workspace and the healthy GL05AX app image; migration 287 is not rolled back by image rollback. Future application/migration images must include the 273-file schema history.

**Operational next boundary:** separate GL05AZ restricted Owner command admission with compensating payment/return journal design, independent real Owner UAT, and journal/source readback before enabling any app-runtime posting.
