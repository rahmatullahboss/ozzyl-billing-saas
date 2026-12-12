# OPS-04 Phase 17 — Private medicine reference correction and history (2026-12-12)

Base and exact live parent `9820d5bd`. Phase 16 independently rechecked: app image `ozzyl-billing:ops04-primary-medicine-20261212` and PostgreSQL both healthy. Prior release returned LIVE_VERIFIED, schema 300, preserved protected rows/runtime and denied anonymous access.

New SQL315 records append-only private evidence revisions, with tenant/evidence composite FK, RLS, immutable original and revision rows. Owners can revise printed MRP and PACK/UNIT basis, DAR number and primary evidence; reason required. No brand/generic/strength/form/manufacturer/pack identity edits. Identical retries return the original revision receipt; changed stale requests fail; historical retry cannot roll back latest values. Readback shows latest correction including explicit unknown/null price, and original plus latest 20 revisions. No shared catalog, stock, sale, global price, automatic MedEx lookup or HMS change.

Exact-source isolated local QA: TypeScript passed on `d4a5ef41` (subsequent changes to QA scripts only). The first PG18 run encountered duplicate test variable name, corrected in `6a8560ba`. Actual canonical migration apply/replay **301/301**, HTTP/PG **15/15** PASS at `6a8560ba`. Mobile Chromium actual shared UI with mock API **3/3 PASS** at `2bb90956` (including correction and original history). Test data is synthetic; disposable PostgreSQL and checkout cleaned. No authenticated production test writes.

Release: exact-parent guarded migration/app release script `scripts/ops04-primary-medicine-revision-release.mjs`, preserves existing configuration and flags and rolls back app on failed health verification; no destructive schema rollback. Live receipt will be recorded only after successful apply/readback.

## Production receipt — LIVE VERIFIED

Released exact source `fdb9169ade08709368ca0ed3c0f7fb24440ff902`, image `ozzyl-billing:ops04-medicine-revisions-20261212`. Preflight passed on schema 300 with SQL315 pending; guarded apply returned `OPS04_PRIMARY_REVISION_LIVE_VERIFIED` on schema 301. PostgreSQL container, application environment, host security and protected row counts unchanged. Anonymous lookup and evidence writes rejected (HTTP 403); revision history/write authorization checks passed. No rollback required. Independent image/health inspection confirms both app and PostgreSQL healthy. Pharmacy activation and automatic MedEx lookup remain disabled. No HMS or global medicine import and no production test data written.

## Phase 18 — Missing brand/strength/pack among generic matches

Base `ddc974b4`, task `task/ops04-missing-variant-20261212`, owner A00. The existing local-first reference screen previously hid the Add action if any related record matched. A separate explicit action now allows a distinct identity to be recorded after reviewing existing results. The new form starts with a blank brand rather than treating the generic query as the brand. Existing server-side duplicate/rights/tenant rules, revision history and external-source policy remain unchanged. No retail product is automatically created because the ordinary product form would bypass Pharmacy-specific admission. No new migration.

Targeted QA: TypeScript PASS at `12da0114`; browser fixture initially had an ambiguous selector because the new form coexists with revision forms; scope fixed at `ae117252`, all four mobile Chromium flows PASS, including adding a second distinct brand/strength/pack and searching both locally. No PG/HTTP rerun required; backend and migrations unchanged. App-only release inherits live source `fdb9169a`, schema 301, preserves all flags and runtime configuration. Live receipt pending.
