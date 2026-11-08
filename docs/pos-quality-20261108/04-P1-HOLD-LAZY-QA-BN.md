# Ozzyl Billing — POS P1 Hold/Recall + Selective Loading — Implementation QA
Date: 2026-11-08 (BDT). Status: isolated code branch. THIS IS NOT A PRODUCTION DEPLOYMENT.

## Repository and branch
- Private repo: `rahmatullahboss/ozzyl-billing-saas`
- Working branch: `task/pos-hold-recall-20261108`, based on previously tested P0 `task/pos-quality-final-20261108` (SHA `00cac5deddc36ab7390853c00e81692ffa643f28`).
- Rechecked remote `main` SHA `0d6344f6051e7b8977584d8d394cd1bd2436147c`; delta since P0 base `77afa40` updates only AGENTS.md / README.md / docs/GITHUB-FIRST-LOCAL-QA-AGENTS-20261108.md, no frontend conflict, but integration onto latest main still needs combined candidate testing.
- Owner's 8 November GitHub-first/local-only QA policy now applies. Worktree use here was an exceptional pre-existing temporary QA checkout for intertwined React files, tests were LOCAL only. Do not multiply worktrees next time; reuse bounded QA workspace. No GitHub Actions/CI.
- Dealer Program branch/files, checkout/stock backend, subscription ledger, financial DB and production untouched.

## Added UX
1. Cashier can hold up to 5 unfinished draft bills **in current tab memory only** (not localStorage, not persisted; closing/reloading/logging out loses drafts). Button 'বিল হোল্ড করুন (সাময়িক)'.
2. Each held card displays customer (or unnamed draft), item count, BDT-local created time, Restore and Discard. Discard requires explicit confirmation. Holding creates no bill, payment, stock reservation or server request; solely stateful frontend.
3. Restoring cannot overwrite current bill/customer/discount; cashier must hold/reset existing unsaved draft first. Never allow hold, restore, discard, or new draft reset during an uncertain POST outcome or committed bill needing receipt recovery.
4. On restore product prices/stock should be rechecked; server remains authoritative. UI clearly labels held drafts ephemeral, non-reserving.
5. Loading heavy secondary React routes on-demand via Suspense: CustomerManagement, TrackedCheckout, TrackedOrders, ExpenseManagement, ReportInsights, OwnerDashboard, StoreTools ProductCatalog/BrandingSettings. Product list still fetched directly from existing shop API with same `active` filtering previously in `listCatalog`, so checkout remains eager.
6. Baseline production Vite main bundle on old branch ~660.24 kB minified (~173.86 kB gzip) and index.css ~293.44 kB; after code splitting latest built main index JS ~501.37 kB (~138.68 kB gzip) and CSS ~226.50 kB. 24.1% smaller minified JavaScript, 20.2% smaller gzipped main JS. **Not a measured p95 speed improvement**. Some build chunk remains >500kB; optimize further only after field metrics.

## Actual local QA commands & evidence
- `npm run build`: PASS (TypeScript 0 issues, Vite/ESBuild pass), output exact main bundle 501.37 kB, warning for >500kB.
- `node --test scripts/verify-pos-hold-mocked-browser.mjs`: 1/1 PASS, Chrome mobile mocked API, hold bill, rejection of restore on nonempty current draft, restore after reset preserving customer/products, 0 financial POSTs.
- `node --test scripts/verify-pos-wave1-mocked-browser.mjs`: 2/2 PASS, scanner stock limit, duplicate-safe confirmed receipt GET retry, and uncertain POST same-key retry.
- `node --import tsx --test tests/pos-stock-guard.test.ts`: 7/7 PASS with reserved stock.
- `OZZYL_RETAIL_BROWSER_QA=product npx tsx scripts/verify-retail-qa.ts`: 1 Chrome PASS against real Fastify+isolated PostgreSQL migrations twice, local restore 28 tables/22 forced RLS.
- `OZZYL_RETAIL_BROWSER_QA=ux npx tsx scripts/verify-retail-qa.ts`: 5 Chrome PASS for UX/Customer/Catalog/Refund/Delivery/Staff against Fastify+isolated PostgreSQL.
- `OZZYL_RETAIL_BROWSER_QA=1 OZZYL_RETAIL_BATCH=1..6 npx tsx scripts/verify-retail-qa.ts`: after latest lazy loading changes each individual batch passed = total 17 Chrome PASS, 0 FAIL (5+3+2+2+3+2). Each invocation ran migrations twice & 155 backend PASS / 0 FAIL / 4 environment-gated SKIP, and disposable snapshot restore verification.
- One exploratory concurrent batch5+6 invocation encountered transient PostgreSQL test timeout (one of 155 backend tests); isolated rerun batch5 PASS, so do not falsely claim original parallel run PASS. Run exclusive QA slots to avoid overload.
- A prior ops test suite `npm run test:ops`: 18 PASS in P0.
- No real physical USB/BLE scanner or POS58/POS80 thermal printer test on deployed retail merchant environment.

## Scope & limitations
- Hold drafts are **temporary**. This is intentional to avoid storing sensitive customer fields unencrypted in browser storage, and avoid misleading stock reservation promises. If customer requests persistent draft across reload/devices, that is separate audited backend feature with appropriate tenant/RLS/financial contract; not quietly implied now.
- Existing API and SQL migration unchanged; no revenue/report/return math changes.
- Full `verify:release-local` on exact combined current-main source not yet certified; shared local QA default has preexisting handover_read grant drift. Source-only work does not authorize live deployment. Fresh encrypted R2 DB+media backup and independently restored-copy production gate not executed in this P1 task. Live signup, cashier permission, after-deploy checks and real hardware UAT pending.

## Combined latest-main candidate verification (2026-11-08)
- Latest verified remote-main base `0d6344f6051e7b8977584d8d394cd1bd2436147c` merged into task via normal non-force local merge, combined candidate SHA `0262ec14a3cdb4beef8bc03c8969f2367343abb2`. Merge touched only AGENTS.md, README.md and GitHub-first QA policy on the main side.
- At exact combined candidate: `npm run build` PASS, `node --test scripts/verify-pos-hold-mocked-browser.mjs` 1/1 PASS, `node --test scripts/verify-pos-wave1-mocked-browser.mjs` 2/2 PASS.
- Combined candidate: `OZZYL_RETAIL_BROWSER_QA=ux npx tsx scripts/verify-retail-qa.ts` 5 real Fastify/PostgreSQL/Chrome PASS, 0 FAIL, independent local ephemeral PG migration and snapshot verification PASS. Larger 17-browser matrix was successfully executed on code-identical P1 source before the main docs-only merge; do not mislabel it as tested after 0262 commit.
- `npm run restore:qa` PASS: separate disposable container restored the local synthetic QA database and matched all tracked data hashes. This is **NOT a fresh production offsite encrypted DB+media backup/recovery**.
- `npm audit --omit=dev --audit-level=high` PASS: 0 vulnerabilities on test environment.
- Default `npm run qa:prepare` remains BLOCKED by older shared local QA DB `handover_read` grant mismatch. Other isolated PG tests work; do not silently alter shared DB roles or bypass this gate.
- **Release decision: SOURCE QA GOOD, PRODUCTION NO-GO** pending actual encrypted R2 DB+media production backup, independent production-copy restore, operator/physical devices, release-local guard and authenticated post-deploy smoke. Never say merged into remote main or deployed until verified.

## Integration instructions
- First verify current main SHA again, reconcile any unpublished local main commits, combine this branch with main (prefer task branch), then run exact combined SHA's local build + API/DB/security + Chrome + backup/restore gates and independent code review.
- Only after all required release gates pass, non-force merge & push main, and deploy under standing authorization. Otherwise STOP with actual blockers and do not assert production-ready.
