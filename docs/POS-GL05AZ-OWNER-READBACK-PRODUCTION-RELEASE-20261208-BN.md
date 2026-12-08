# GL-05AZ — Owner Original GRN/AP Readback Production Release

**Date:** 2026-12-08  
**Current release state:** **LIVE VERIFIED — READ-ONLY OWNER GRN/AP JOURNAL INSPECTION**.  
**Main feature SHA:** `aa9de9c9440a2ab4d54339f9122a4c04c9c6c2de`  
**Previous healthy app:** `ozzyl-billing:gl05ax-owner-ap-config-only-20261208`  
**Candidate:** `ozzyl-billing:gl05az-owner-ap-journal-readback-20261208`  
**Release checkout:** `/data/pos/pos-gl05az-release-20261208`

## Exact deployment scope and isolation

This is a **read-only** Owner-specific Receipt UUID → recorded Purchase Receipt, Supplier Payable, original stored Journal and immutable source audit inspection. No journal posting endpoint, no Supplier AP payment/return compensating writer, no external bank verification, no opening GL import, no general financial posting authorization. The `gl05az` UI explicitly shows **Posting: OFF** and does not claim current SQL287 source digest replay. Neither this deployment nor its migration invokes the SQL287 journal writer. `ozzyl_app` still cannot EXECUTE that writer or INSERT/SELECT arbitrary journal table rows.

- **SQL288**: `g17_grn_ap_journal_readback(uuid,uuid)` Owner-bearer-proven STABLE SECURITY DEFINER SELECT, grants `ozzyl_app` EXECUTE on **that function alone**. New exact receipt GET handler requires Owner subscription and tenant proof, REPEATABLE READ READ ONLY transaction, 7-second statement timeout, 10/min rate cap, private/no-store response and security headers.
- Docker image uses the **exact GL05AX live image as FROM parent**, copies Main-built API and Web bundles, original **SQL287** (for full 274-file migration replay parity) and new **SQL288**, no package installation/network downloads. G07/G08, G12/G15, GL05AU/AV/AX and CP79 remain inherited.
- Fresh preflight expects Production **273** canonical migration receipts through SQL287 and **zero prior SQL288**. The SHA256 of both SQL287 and SQL288 must match exact files in the candidate image. Requires healthy app/PG, unchanged G07/G08/G12/G15/CP79 and Dealer public application OFF, all **78 existing Compose overlays**, and an exact image-only change to `app` or `migrate` in the generated Compose document. Paired encrypted DB + private-media restore marker must be **less than 12 hours** old. No environment/secret value exposed in reporting.
- Script `node scripts/gl05az-live-preflight.mjs` read-only. Actual initial result: **`GL05AZ_OWNER_READBACK_RELEASE_PREFLIGHT_PASS`**; SQL288 SHA256 `783e62c349c5e6cc8d620f3e025c5f3ca6a2bf17d3022e0b8712f1c3e45b3a4a`, prior schema 273, backup age **9.47 h**, existing 78 overlays. No production changes.
- `GL05AZ_SCHEMA_RELEASE=YES node scripts/gl05az-live-migrate.mjs`: invokes only the existing canonical Compose `migrate` job under the image override; verifies exactly one new SQL288 receipt **273→274**, exact SHA, Owner-only read-function grant, denies SQL287 writer/Journal generic app grant, FORCE RLS and zero Purchase/Payable/Payments/Returns/Stock/Journal source rows added by the migration, unchanged live app and PG container identities. No automatic SQL rollback: forward-only immutable canonical history.
- `GL05AZ_APP_RELEASE=YES node scripts/gl05az-live-app-deploy.mjs`: requires already verified 274 ledger and checksum. Replaces **only app image** over all existing Compose overlays, verifies readiness, all prior env/feature flags, existing DB instance, anonymous 401 on new Owner readback + old Finance/Dealer routes, public Dealer application OFF, and homepage HTTP 200. On failure reverts only the app to the exact prior GL05AX image, leaving SQL288 applied.

## Engineering QA acceptance

Disposable real PG18 **274/274 fresh migration and second no-op replay PASS**; authenticated Owner readback 401/403/200, no receipt, missing AP, unposted original receipt, stored journal amount & audit matched but source digest unchecked, changed payable, recorded supplier payment, Owner revocation and exact-once concurrent first journal tested only in disposed QA database. **15/15** combined GL05AU/GL05AW/GL05AZ source/safety unit tests, **28/28** mobile 390px and desktop 1280px Supplier UI Chromium, **13/13** Chart/GL05AX Chromium, full monorepo TypeScript, API esbuild and complete G07/G08-enabled Vite build **PASS**.

## Owner release limitations

Existing merchant data remain untouched by release procedures; no real merchant authenticated Owner UAT has been performed. A posted stored journal receipt and an equal booked amount **do not** independently prove current source SHA256, supplier bank remittance, opening balance or complete accounts payable settlement. GL05AW **NO_GO** remains in effect. A separate cross-source/digest recomputation and compensating payment/return approval is needed before any normal Owner-facing financial posting action. Keep both release worktree and prior healthy image for rollback; never delete canonical SQL receipts.

## Actual Production cutover receipt — 2026-12-08

- Main feature commit `aa9de9c9440a2ab4d54339f9122a4c04c9c6c2de`; release scripts merged non-force at `9984dbaa02b6a8d9fc37701abe46b1ebb7b6cbc5`.
- Fresh read-only `GL05AZ_OWNER_READBACK_RELEASE_PREFLIGHT_PASS`: previous GL05AX app healthy, **78** existing Compose overlays, image-only app and migrate diffs, ledger **273**, SQL287 historical and SQL288 candidate/image hashes validated. Paired encrypted PostgreSQL + private-media restore marker **9.51 h** old at admission, accepted under 12-hour gate. No financial mutation by preflight.
- Executed `GL05AZ_SCHEMA_RELEASE=YES node scripts/gl05az-live-migrate.mjs`: **`GL05AZ_SQL288_READONLY_SCHEMA_RELEASE_PASS`**, canonical migration receipts **273 → 274**, SHA256 `783e62c349c5e6cc8d620f3e025c5f3ca6a2bf17d3022e0b8712f1c3e45b3a4a`. Owner read-function EXECUTE granted to app; SQL287 restricted journal writer still denied to app; generic journal DML denied, FORCE RLS preserved. Purchase/stock/payable/payment/return/journal and mapping row counts unchanged; app/PG container identities unchanged.
- Executed `GL05AZ_APP_RELEASE=YES node scripts/gl05az-live-app-deploy.mjs`: **`GL05AZ_OWNER_READBACK_APP_RELEASE_PASS`**. Actual image now `ozzyl-billing:gl05az-owner-ap-journal-readback-20261208` **healthy**, `/api/ready` HTTP 200, **274** schema receipts. Only app image changed; environment flags unchanged, DB instance unchanged, inherited G07/G08/G12/G15, GL05AU/AV/AX and CP79 maintained, public Dealer application OFF. Anonymous Owner Receipt Audit and prior accounting API HTTP 401; no release rollback needed.
- Independent post-cutover database readback: ledger **274**, `gl_journal_entries=0`, `gl_journal_source_audit=0`, `ozzyl_app` EXECUTE on new read-only function **true**, EXECUTE on GL05AY writer **false**, direct Journal INSERT **false**.
- GL05AW independent read-only audit updated on Main `761141d025` to recognize **274 / SQL288** and still deliberately returns **`NO_GO`** (exit 2). It sees two named restricted/readback functions but cannot certify source-to-journal coverage, supplier payout, refund/return compensation or bank attestation; its 6/6 negative safety tests PASS.
- All tests reported as PG18 source/Owner authentication are **isolated disposable QA**, not signed real-merchant Owner UAT. **No GL journal/financial posting was executed against Production**. The restricted writer remains unavailable to normal POS users. The actual current image and source worktrees are retained for safe future app-only rollback.

### Operational status

**Completed:** individual Owner Receipt ID readback, schema/API/UI integration, exact permission boundary, migration, Main release and post-cutover health/security validation.  
**Not completed:** independently recomputed SQL287 source SHA256/receipt digest, actual merchant Owner UAT with real GRN/AP rows, app-side financial POST authorization, supplier payment/return compensating journals, bank payout verification, complete inventory/AP reconciliation. No revenue/inventory accounting certification is claimed.
