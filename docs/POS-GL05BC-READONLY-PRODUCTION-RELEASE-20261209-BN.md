# GL-05BC — Production Read-only Recorded Supplier Adjustment Release

**Date:** 2026-12-09  
**Engineering Main:** `04b948d5cf980aed418a49fdd2ac955f0b95cd33`  
**Healthy Production source:** `ozzyl-billing:com01-manual-receipt-binding-20261208`  
**Target image:** `ozzyl-billing:gl05bc-grn-ap-recorded-adjustments-20261209`  
**Initial production schema:** canonical **279**, last `293_platform_subscription_manual_receipt_binding.sql`.  
**Operator worktree:** `/data/pos/pos-gl05bc-release-20261209`.

## Strict read-only scope

SQL294's `g17_grn_ap_adjustment_source_readback(shop,receipt)` only reads original recorded supplier payments, physical return stock events, AP-return allocations, refund receivables and manually recorded refund receipts. API readback presents recorded due and a separate STATUS but never shows bank/cash or GL as certified. **No journal POST, supplier payment action, bank call or historical backfill.** The existing Owner readback route retains cryptographic Owner authentication, tenant isolation, rate limits and read-only transaction.

## Engineering before release

- Isolated real PostgreSQL18 **280/280 canonical migration apply and idempotent replay PASS**. Synthetic exact GRN + one original journal + recorded payment 100 minor + physical return 1000 + AP offset 900 + receivable 100 + recorded refund receipt 50 → recorded due 0; no extra journal row. Deliberate allocation and refund amount manipulation fail closed in rollback-only disposable tests.
- **24/24** source/safety Node, **46/46** Supplier Chromium desktop/mobile, **13/13** Chart Chromium; TypeScript, API and Web production build PASS.
- COM01 source-binding SQL293 remains unchanged; latest Main already includes concurrent COM01 UI tweaks. All positive GRN/AP evidence in these tests is synthetic and does not constitute a signed Production merchant UAT.

## Guarded release

- Image is based on the current exact healthy COM01 manual-source-binding Production image. `ops/releases/gl05bc-readonly.Dockerfile` adds only compiled API/Web plus SQL294; all prior GL05BB/BA/AZ and COM01 feature labels inherited.
- `node scripts/gl05bc-live-preflight.mjs` demands healthy exact parent & PostgreSQL containers, unchanged app flags, all original Compose overlays, candidate image labels, **app image-only / migrator image-only Compose diff**, SQL293 checksum, SQL294 image and source SHA `b9477453d28c7cef9b685f726e0176cbd39f57fb0b8c79f7fe0c2cd824090a2f`, original restricted SQL287 journal writer EXECUTE denied to normal app, direct journal DML denied, and genuine independently verified paired encrypted DB/private-media R2 backup **younger than 12h**. Initial read-only preflight PASS at backup age **9.75h**, **84** inherited Compose overlays, canonical schema **279**, zero live writes.
- `GL05BC_SCHEMA_RELEASE=YES node scripts/gl05bc-live-migrate.mjs`: independently repeats preflight immediately before exact one SQL294 migration **279→280**, verifies SQL SHA, Owner read-only function EXECUTE, SQL287 original writer still denied, direct Journal INSERT/SELECT still denied, FORCE RLS, exact unchanged merchant finance/source row counts, unchanged current app and PostgreSQL containers.
- `GL05BC_APP_RELEASE=YES node scripts/gl05bc-live-app-deploy.mjs`: app-only cutover after schema280 and permission checks, same existing Compose overlays and environment, healthy `/api/ready` 200, anonymous Owner GET 401, public Dealer application stays disabled. If health checks fail rollback **app-only** to exact COM01 parent. SQL294 is forward-only canonical migration: never delete or fake its receipt.
- Independent GL05AW Supplier AP posting gate must remain **NO_GO**: no merchant-original source-locked posting authorization, supplier payment/return compensating journal, bank disbursement verification or financial close.

## Actual Production release receipt — LIVE VERIFIED

- Non-force feature Main `04b948d5cf980aed418a49fdd2ac955f0b95cd33`; release files Main `0c3b43b157dbc9a53d9c7d2067f0e32169a67c9d`. Existing COM01 SQL293/receipt binding and UI regression retained.
- Fresh **`GL05BC_RECORDED_ADJUSTMENT_READONLY_PREFLIGHT_PASS`**: exact healthy COM01 source image, **84** inherited Compose overlays, sole app/migrator image diff, SQL293 existing SHA256 verified, SQL294 local+image SHA `b9477453d28c7cef9b685f726e0176cbd39f57fb0b8c79f7fe0c2cd824090a2f`, paired encrypted DB/private-media restored R2 backup marker genuine and **9.8 hours old** on final schema admission, app financial writer denied, preflight made no Production changes.
- `GL05BC_SCHEMA_RELEASE=YES node scripts/gl05bc-live-migrate.mjs` → **`GL05BC_SQL294_READONLY_SCHEMA_RELEASE_PASS`**. Exactly **279→280** canonical migration receipts, SQL294 checksum matched, Owner-only cryptographically authorized read function EXECUTE to app, SQL287 restricted original supplier journal POST function EXECUTE=false, generic Journal SELECT/INSERT denied, FORCE RLS true, original financial source row counts unchanged, COM01 app and PostgreSQL containers unchanged during schema migration; zero Production journal posting calls.
- During initial app attempt, the release command observed GL05BC candidate image **already temporarily starting** and exited safely with `GL05BC_PARENT_APP_CHANGED` before changing anything itself. Independently observed a healthy rollback to the old COM01 parent, same canonical schema280 and `/api/ready` 200. Do NOT claim that initial attempt succeeded or infer another process's intent.
- Re-ran guarded **`GL05BC_APP_RELEASE=YES node scripts/gl05bc-live-app-deploy.mjs`** from exact healthy COM01 parent; **`GL05BC_OWNER_RECORDED_ADJUSTMENT_APP_RELEASE_PASS`**. Actual image `ozzyl-billing:gl05bc-grn-ap-recorded-adjustments-20261209`, healthy, **84** inherited overlays/COM01+CP79+G07/G08+G12/G15+Dealer flags and full environment unchanged, PostgreSQL container identity unchanged. App-only rollback to COM01 parent was not required by successful retry.
- Independent post-cutover proof: new app **healthy**, PostgreSQL **healthy**, migration ledger **280**; `gl_journal_entries=0`, `gl_journal_source_audit=0`; app read EXECUTE **TRUE**, original restricted journal writer EXECUTE **FALSE**, generic journal INSERT **FALSE**. `/api/ready` HTTP 200; anonymous Owner exact receipt readback HTTP **401**; public Dealer application remains OFF.
- GL05AW read-only readiness audit after release returns **NO_GO** (expected exit 2, NOT an app release failure): Production currently has **zero actual original purchase receipts/payables/payments/returns/journals**, AP slot mapping revision **0**, and no independently certified supplier bank disbursement or source-locked financial journal contract. No actual merchant positive source matching or signed Owner UAT is possible from those zero source records. Positive payment+return+refund source tests used only disposable real PG18 fixtures.

**Final status: LIVE VERIFIED — Owner-only recorded adjustment source readback. Financial posting, bank settlement, payable closing certification and compensating journals remain BLOCKED / NO-GO.**

**Rollback:** retain `ozzyl-billing:com01-manual-receipt-binding-20261208` as the last healthy parent for an app-only rollback, and `/data/pos/pos-gl05bc-release-20261209` operator worktree; SQL294 is a forward-only canonical migration and MUST NOT be deleted on rollback. Future agents must use baseline schema280.
