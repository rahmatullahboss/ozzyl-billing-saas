# GL-05AX — Owner Supplier AP Liability Mapping Production Release

**Date:** 2026-12-08  
**Release state:** **LIVE VERIFIED — CONFIGURATION ONLY**. Production schema + app release completed on 2026-12-08.  
**Feature Main SHA:** `1503e7693c62c6520d5ef11046ef5ee19ff68578`  
**Previous healthy Production image:** `ozzyl-billing:com02-cp79-commission-audit-20261208` (parent revision `73e2e3d53d237a50436e3570e40dccdf08161c98`).  
**Candidate:** `ozzyl-billing:gl05ax-owner-ap-config-only-20261208`.  
**QA/Release checkout:** `/data/pos/pos-gl05ax-release-20261208`.

## Scope

Adds a nine-slot Owner Settings mapping `SUPPLIER_AP_PAYABLE` requiring an active revision-matched Chart `LIABILITY` account. Optional and never automatically populated. Existing 4-, 6- and 8-slot clients cannot silently erase the new slot. A new nine-slot UI can explicitly clear AP by sending JSON null. No journal post, account balance, Supplier Payable writer, bank payout, financial permission, supplier refund, invoice or stock mutation.

Forward-only `sql/286_gl_supplier_ap_liability_mapping_config_only.sql` **only replaces the three G17 configuration functions** and remains fully revisioned, Owner-cookie proofed, transaction-serialized, replay-safe and FORCE RLS protected. Migration 271→272 does not insert new merchant rows and cannot be rolled back by deleting a migration receipt.

## Exact isolated acceptance

- Real disposable PG18 **272/272 fresh apply, 272/272 no-op replay PASS**. Authenticated Owner HTTP CREATE/CAS/ID retry/stale/role/cross-shop/revocation, Liability-vs-Asset and alias denial, old 4/6/8-slot preservation, explicit-null AP clear and replay, stale chart account handling and zero journal writer: PASS.
- React Owner Chart Settings Chromium **13/13 PASS** (390px mobile, 1280px desktop, save/reload/clear, old Chart/Opening workflows). Focused TS PASS, API/Web production build G07/G08 ON PASS.
- GL05AW safety gate **6/6 PASS**; it explicitly accepts either canonical 271/SQL285 or prospective 272/SQL286 hash with no journal admission. **AP journal remains NO-GO.**
- Source-only image based on current verified CP79 Production image, copies `dist/server`, `dist/web` and **only SQL286**. Network-disabled Docker build PASS, compiled Node server syntax PASS, SQL286 image SHA256 `d9e54fe77e2df790f2acfc5d029ac88e08f737d43ae935bde88f7d48a427dddd`.
- Preflight `GL05AX_CONFIG_ONLY_PREFLIGHT_PASS`: current app and PG healthy, 77 existing Compose overlays, only app image or migrator image changes, G07/G08 ALL_SHOPS, G12/G15 shop opt-in, COM02 CP79 auditing enabled, public dealer application OFF, no generic app journal DML. Actual production migration ledger 271 and SQL286 absent before release. Restored encrypted DB/private-media backup marker verified as today’s 03:25 UTC marker (**7.41 h** old at readback), verified paired restored evidence and 12-hour age policy PASS. Marker is an existing scheduled recovery proof, not a new backup taken by release process.

## Two protected operations

1. `node scripts/gl05ax-live-preflight.mjs` (read-only). Required status `GL05AX_CONFIG_ONLY_PREFLIGHT_PASS`.
2. `GL05AX_SCHEMA_RELEASE=YES node scripts/gl05ax-live-migrate.mjs`: rechecks preflight and source, runs the existing canonical Compose migrator **only once** using `gl05ax-migrate.yml`, verifies one new forward-only SQL286 receipt, exact SHA256, row-count invariants, unchanged app/PG containers and no generic journal INSERT. **Do not apply** if preflight fails, previous Main/version changes, DB recovery proof expires or a competing migration appears. SQL is forward-only; stop on failure, do not invent a rollback.
3. `GL05AX_APP_RELEASE=YES node scripts/gl05ax-live-app-deploy.mjs`: requires validated ledger 272, switches **app service only** to GL05AX image over exactly the current CP79 Compose overlay stack, checks env/flags/CP79/G15/G07/G08, HTTP Owner/Platform/Dealer unauthorized denial, Dealer public application disabled, price plans UNCONFIGURED and readiness 200. On error attempts app-only rollback to CP79 image; SQL286 remains applied even after any image rollback. **No migration is executed by this app script.**

## Owner rollback and deployment custody

The AP Liability mapping is still only configuration. Production Owner authenticated UAT with a real Liability account has not happened before activation. A rollback to an old eight-slot application can fail an edit because its strict request schema does not understand AP, but the database preserves AP and refuses silently destructive changes. Do not remove the release checkout because the live Compose image override references it. Prior CP79 image must remain available. The source audit (GL05AW) stays NO-GO for Supplier AP journal and bank disbursement even after a successful mapping release.

**Release is not a GL finance certification or Supplier payment approval.**

## Actual Production cutover receipt — 2026-12-08

- Release scripts and guarded evidence merged non-force Main `748c8b00429276f993f18d80669f711283181859`.
- Actual preflight: `GL05AX_CONFIG_ONLY_PREFLIGHT_PASS`, 77 unchanged inherited Compose overlays, app/migrator **image only** differences, paired encrypted DB/private-media restore marker validated, backup age 7.45 hours at admission, G07/G08/G12/G15 + COM02/CP79 preserved, source SQL286 SHA256 `d9e54fe77e2df790f2acfc5d029ac88e08f737d43ae935bde88f7d48a427dddd`.
- `GL05AX_SCHEMA_RELEASE=YES node scripts/gl05ax-live-migrate.mjs` **PASS**: canonical forward-only `286_gl_supplier_ap_liability_mapping_config_only.sql`, actual production migration ledger **271 → 272**, same app and PostgreSQL containers; no change to recorded Supplier Payables, Payments, Returns, existing mappings or Journals; no generic app Journal DML grant.
- `GL05AX_APP_RELEASE=YES node scripts/gl05ax-live-app-deploy.mjs` **PASS**, runtime image now `ozzyl-billing:gl05ax-owner-ap-config-only-20261208`, app healthy. Independent `/api/ready` HTTP 200, ledger **272** with SQL286 last. All app environment values unchanged, no DB replacement, prior 77 Compose overlays preserved plus image-only new overlay, CP79 & G12/G15 & G07/G08 retained, Dealer public application remains OFF, no Finance/Dealer unauthorized access opened. No rollback required.
- GL-05AW **independent live read-only audit** after cutover correctly gives **`NO_GO`** (exit 2): `NO_SOURCE_LOCKED_AP_POSTING_CONTRACT`, `NO_RECORDED_AP_SOURCE_FOR_REAL_RECONCILIATION`, `AP_JOURNAL_RECEIPT_AND_BANK_PAYOUT_NOT_INDEPENDENTLY_ATTESTED`. It recognizes SQL286 version 272 and now no longer flags the mapping capability itself as absent.
- No actual Supplier AP journal, cash/bank payment, supplier refund reconciliation or full Inventory Asset certification was enabled; no merchant-specific authenticated Owner UAT was performed. Keep the release checkout and previous CP79 image for app rollback.
