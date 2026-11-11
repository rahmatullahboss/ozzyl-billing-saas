# RI-06 — Verified Gross Margin (local QA, ১১ নভেম্বর ২০২৬)

## অবস্থা ও scope

**Task branch/worktree:** `task/a00-ri06-verified-margin-20261111`. এটি **local, uncommitted candidate**; GitHub `main`, remote release বা Production deploy হিসেবে দাবি করা যাবে না। প্রথম যাচাইয়ে branch `origin/main` থেকে ৮ commit পিছিয়ে ছিল; merge বা release-এর আগে latest main rebase/merge-parent integration এবং independent review দরকার।

RI-06 কেবল historical source-backed, **invoice-scoped gross margin preview**। কোনো net profit, shop-wide total, tax filing, payout, bank/cash balance বা accounting ledger নয়। এটি কোনো SQL migration, COGS historical backfill, stock/receipt mutation বা নতুন data source যোগ করে না।

## Implementation boundary

- `GET /api/shops/:shopId/retail/cogs/verified-margin?days=30|60|90&page=1&limit=20`: authenticated active **OWNER** membership, in-transaction owner recheck, tenant-specific `shop_id`, PostgreSQL forced RLS এবং `scopedTx(..., {isolation:'REPEATABLE READ',readOnly:true})`।
- ২৫ invoice/page limit; lines এবং SALE/RETURN stock events bounded। Reporting period invoice creation date (Asia/Dhaka boundary); refund/return effects *বর্তমান snapshot* অনুযায়ী, refund-date cashflow নয়। `totalInvoices` period count, `verifiedInvoicesOnPage` কেবল বর্তমান page-এর known count; shop-wide verified profit aggregate দাবি নয়।
- Gross margin = invoice billed amount (server-authoritative discounts already included) − immutable invoice tax snapshot − recorded return credit − original physical COGS + verified physical return COGS recovery।
- COGS কেবল matching physical SALE/RETURN stock event, exact quantity (return quantity must not exceed original sale quantity) ও immutable nonblank source reference/version provenance (`APPROVED_OPENING`/`VERIFIED_RECEIPT`) থাকলে known। Pending delivery, service/untracked item, unknown or missing COGS, unmatched return, unverified tax+credit allocation (including tax + credit exceeding original total), inconsistent totals হলে `grossMarginMinor=null`; zero/inferred COGS নয়। Negative gross margin অনুমোদিত, কিন্তু `netProfitMinor=null` এবং `auditedNetProfit=false` সবসময়।
- UI: OWNER-এর পণ্য তালিকা → পণ্য ও স্টক tab-এ `VerifiedGrossMarginPanel`; ৩০/৬০/৯০ দিন, pagination, per-invoice coverage reason; মূল বিলিং UI বা stock posting অপরিবর্তিত।

## Fresh local verification

| Command | Evidence |
|---|---|
| `node --import tsx --test tests/ri06-verified-gross-margin.test.ts` | **10/10 PASS**, 0 skip |
| `npm run typecheck` | **PASS** |
| `node --import tsx scripts/verify-a00-ri05-ri07-qa.mjs` | disposable loopback **PostgreSQL 18**; fresh 51 migrations PASS, replay 51 skipped; core **35/35 PASS**, real DB integration **1/1 PASS**, 0 skipped; disposable database dropped |
| `npm run build` | **PASS** (`tsc`, `vite`, `esbuild`), RI-06 UI chunk produced; unrelated bundle-size warnings |
| `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=17 OZZYL_E2E_END_BATCH=17 npx tsx scripts/verify-pos-isolated-release.ts` | **PASS**, 2 browser spec files, local disposable PG migration/RLS preflight PASS, QA database dropped |

Direct `node --import tsx --test tests/a00-ri05-ri07-pg.test.ts` without the guarded disposable runner was **SKIPPED** by design and is **not** counted as a passing database test. Plain `node scripts/verify-a00-ri05-ri07-qa.mjs` was incorrect for the TypeScript-importing test runner; the successful execution used `node --import tsx`.

## Release hold / next certification gates

1. **Combined runtime commit `ee1e4322f6119f820580f689c912e6f3df1d6552` has now been checked out and tested locally:** RI-06 11/11, TypeScript, production build, guarded PG18 51 migrations + 35 core + 1 real DB, isolated Browser batch 17 (2 spec files), and native batch offset 100 count 10 (71 tests: 70 pass / 1 skip). Local disposable databases were dropped. Batch offsets 0/70/90 (31/44/26 tests respectively; 0 failures) were tested on earlier runtime `dab7d606`, before the additional tax+credit validation. **Full native and browser matrices are not certified.**
2. Full one-shot `npx tsx scripts/verify-retail-qa.ts` exceeded its 110-second child timeout. Subsequent `database does not exist` errors came after the disposable DB was cleaned up; no full-suite PASS claim. Use bounded isolated batches for remaining source regression. Reconcile newest `main` (still actively advancing) and perform non-force integration + exact merged SHA QA; preserve other agents' commits.
3. Follow production encrypted backup and independent restore gate before any live deployment. **No production or shared DB mutation performed during this RI-06 review.**

**Known reporting limitation:** partial return with tax cannot safely allocate return credit to tax/revenue in current evidence; report intentionally suppresses the margin until complete immutable allocation exists. Product catalog cost price is not a replacement for historical COGS.


## Full-source exact-SHA regression certification (2026-11-11)

**Runtime source SHA:** `ee1e4322f6119f820580f689c912e6f3df1d6552`. Tests used a dedicated local exact-SHA checkout with lockfile-clean `npm ci`; no shared or production PostgreSQL data. **The later documentation-only commits do not change runtime code.**

- **Native:** 125 discovered test files, all 13 bounded `node --import tsx scripts/qa-a00-ri57-batch.mjs native <offset> <count>` batches (offsets 0,10,...,120; count 5 for final) **PASS**: 588 assertions/cases = **580 PASS, 8 SKIP, 0 FAIL**. All isolated PG18 51-checksum migrations and replay, FORCE RLS, disposable role/DB cleanup PASS. Native skip reasons are not counted as passing behavior.
- **Browser:** 51 discovered spec files, all 26 bounded `node --import tsx scripts/qa-a00-ri57-batch.mjs browser <offset> <count>` batches (offsets 0,2,...,50; count 1 for final) **PASS**: 89 cases = **87 PASS, 2 SKIP, 0 FAIL**. Each batch recreated and removed its own isolated PG18 database and restricted role.
- **Intentional browser skips covered separately:** `npx playwright test --config browser-tests/ri02-product-intelligence.config.ts` **1/1 PASS** and `npx playwright test --config browser-tests/ri07-consent-panel.config.ts` **1/1 PASS**. Those component harness cases are intentionally skipped in standard `local-chrome` project; they have distinct fixture configs.
- **Focused RI-06:** `node --import tsx --test tests/ri06-verified-gross-margin.test.ts` **11/11 PASS**. `npm run typecheck`, `npm run build`, `node --import tsx scripts/verify-a00-ri05-ri07-qa.mjs` (51 migrations+replay, 35 core and 1 real PG) and isolated Browser batch 17 **PASS** at runtime SHA.
- The legacy one-shot `npx tsx scripts/verify-retail-qa.ts` **did not finish** under its per-child 110-second timeout. Its secondary `database does not exist` exceptions resulted after clean disposable DB cleanup and do not establish an RI-06 regression; the above comprehensive bounded matrix is the verified alternative.

**Web + Android reuse:** Reuses the existing React/Vite `web/main.tsx` Product/Stock route and existing COGS `src/retail/cogs-evidence-routes.ts` with Owner-only PostgreSQL read-only service; no parallel billing or mobile backend. The Capacitor shell bundles `dist/web` and will need updated Android build/sync/QA and native-app release/versioning to display the new UI; production web-only deployment does not update installed APKs. No Android native changes, migration, bill posting or refund posting in RI-06.

**Release gate remains:** reconcile latest remote `main`, independently review combined diff, generate non-force merge-parent candidate, re-test exact merged SHA and applicable Android compatibility/preflight, and satisfy production encrypted DB+media backup and independent restore before live Docker deployment. No claimed merge or production deploy at this point.
