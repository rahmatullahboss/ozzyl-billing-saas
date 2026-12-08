# GL-05BA — Production Release (Read-only Source Digest)

**Date:** 2026-12-08  
**Source Main feature:** `5015ed4bb44f4d86de84f63247e3879c9908529d`  
**Initial release state:** STAGED; actual cutover receipt is appended only after verified execution.  
**Exact healthy parent:** `ozzyl-billing:com01-renewal-evidence-20261208`  
**Candidate:** `ozzyl-billing:gl05ba-original-grn-source-digest-20261208`  
**Operator worktree:** `/data/pos/pos-gl05ba-release-20261208`.

## Changes and hard financial boundary

Only SQL291 `g17_recompute_grn_ap_source_digest(uuid,uuid)` and updated Owner readback/compact UI are added. Read-only `STABLE SECURITY DEFINER` SQL291 independently reconstructs the original canonical SQL287 source digest from current GRN physical, COGS and Supplier Payable evidence; it refuses missing/changed source or supplier payment/return adjustments. Existing SQL287 posting function remains **NO EXECUTE for `ozzyl_app`**, generic journal INSERT/SELECT DENIED, journal FORCE RLS preserved. No new POST/Pay button or bank/settlement certification. The COM01 renewal and Owner subscription lifecycle features, CP79, G07/G08, G12/G15, Dealer flags and original POS environment remain unchanged.

- The new image is based on the **exact healthy COM01 SQL290 Production parent**. Dockerfile copies only compiled API/Web bundles and the new canonical SQL291 file. Existing 81 Compose overlays are retained and overridden with app image or migrator image **one service at a time**.
- `node scripts/gl05ba-live-preflight.mjs` is read-only and must PASS immediately before executing a release: exact healthy COM01 parent image, healthy PostgreSQL, **276** applied schema receipts (last SQL290), SQL290 SHA256 exact to source, SQL291 absent, candidate SQL291 SHA256 exact to Docker layer, prior restricted writer EXECUTE denied, 81 existing overlays present, app-only/migrator-only Compose diff, G07/G08/G12/G15/CP79/COM01 labels inherited, paired encrypted DB+private-media isolated restore evidence **younger than 12 hours** and `/api/ready` 200.
- Actual preflight **`GL05BA_SOURCE_DIGEST_READONLY_PREFLIGHT_PASS`** at initial admission; SQL291 SHA256 `0ab81633ff27c7537f244a5ee9d73c3fa02dbe4a885ab579c13ec5000997b5d9`, backup age **11.36 hours**, 81 overlays, previous canonical ledger 276, COM01 SQL290 checksum verified. This is NOT a lasting authorization: the migration script repeats the preflight and fails if backup expires or another agent changes the live image/schema.
- `GL05BA_SCHEMA_RELEASE=YES node scripts/gl05ba-live-migrate.mjs` runs the existing canonical Compose migrator under only the candidate migrator image, verifies **276→277 exactly one forward-only SQL291 receipt**, source/image SHA256, new read function EXECUTE true, restricted writer and direct journal DML denied, FORCE RLS, unchanged financial source row counts, same app/PG containers, **zero Production journal posting**.
- `GL05BA_APP_RELEASE=YES node scripts/gl05ba-live-app-deploy.mjs` verifies schema277 and permissions, then only app image is changed; requires healthy app and `/api/ready`, same environment and DB container, authenticated Owner-only route 401 for anonymous requests, public Dealer application OFF, existing overlays unchanged. On failure revert app-only to the exact COM01 parent while retaining forward-only SQL291 history; never delete migration receipts.
- GL05AW read-only AP gate accepts COM01 275/289, 276/290 and GL05BA 277/291 expected exact ledger/checksums but remains **NO_GO**, bank payout / financial posting still not certified.

## Engineering QA

Isolated real PostgreSQL18 **277/277 fresh apply & no-op replay PASS**, synthetic original physically verified GRN/AP posted only on disposable QA engine, independent SHA256 equals stored original SQL287 source digest, changed payable/product source, missing physical and adjustment fail closed. Anonymous, Cashier and foreign Owner denied. **19/19** source/safety tests, **34/34** mobile/desktop Supplier Chromium, **13/13** Chart Chromium, full TypeScript, API and Web G07/G08 build PASS. These are not signed real merchant Owner UAT and do not prove supplier payouts or Inventory Asset closing parity.

**Remaining explicit NO-GO:** Owner-authorized financial posting command, compensated supplier payments/returns/refunds, independent journal receipt recomputation, bank/cash disbursement proof, opening balances, full AP/stock valuation reconciliation. Never mislabel original source SHA256 matching as certified Supplier AP or posted money.
