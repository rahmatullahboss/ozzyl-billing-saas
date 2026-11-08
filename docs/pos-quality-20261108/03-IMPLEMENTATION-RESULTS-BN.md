# Ozzyl Billing POS — Wave 1 implementation & validation report

**Date:** 2026-11-08 (Asia/Dhaka).
**Status:** Scoped P0 fix verified in LOCAL CODE + disposable QA, **NOT merged into main and NOT deployed** at this checkpoint.
**Baseline main:** `77afa406c86feb79fb9aa819843761aaab3ce183`.
**Git working branch:** `task/pos-quality-final-20261108`, based on `task/pos-quality-p0-wave1-20261108`.
**Dealer Program:** no source/schema or landing/dealer files modified. Any unrelated local visual screenshots or other agents' work must remain unstaged.

## Implemented
1. Frontend scan/quick-add aggregates **all** cart rows for a tracked product before adding a unit. It checks `availablePieces` where supplied, otherwise `stockOnHand-reservedPieces`; reserved pieces remain unavailable. Rechecks within React state updater to prevent rapid duplicate click bypass. Server transactional stock check remains authoritative.
2. The scanner has a synchronous `scanFlight` ref to prevent multiple overlapping scans.
3. Normal bill POST success is a financial commit acknowledgment: clear inFlight idempotency key and record bill ID/number **before** attempting GET receipt. On receipt GET fail, user sees saved-bill confirmation, `রসিদ আবার খুলুন`, and `পরের বিল`. GET-only recovery never repeats POST. Unknown POST outcome retains original inFlight key/payload and does not falsely assert success.
4. Checkout buttons disable while a posted bill is awaiting explicit next-bill reset. Additionally, **New Bill/reset is disabled while original POST outcome remains unknown**; reset() itself refuses to discard its idempotency key/payload, and shows Bengali recovery guidance.
5. Local isolated browser script port changed from fixed to dynamic to avoid another developer/test runner.
6. Existing full Retail QA runner too-large 6-spec Playwright batch split into 6 smaller batches, at most 2 spec files/batch, with opt-in `OZZYL_RETAIL_BATCH=1..6` for reproducibility; prevents 95s single batch timeouts and protects 6-signups/IP/hour QA rate limiting. Restored selector `বিল + ইভেন্ট CSV` in historical browser test (old label was `CSV ডাউনলোড`).

## Actual test evidence — source-specific
Local source worktree: `/data/pos/ozzyl-billing-pos-wave1-run-20261108`, existing Node 22 / Fastify/React/Vite/PostgreSQL 18; `node_modules` symlinked to dependency-equipped existing local QA worktree, no production DB.
- `npm run typecheck` — PASS, 0 diagnostics.
- `npm run build` — PASS, API and Vite; JS main chunk ~660kB, warning remains (measured optimization backlog).
- `node --import tsx --test tests/pos-stock-guard.test.ts` — **7 PASS / 0 FAIL** incl reserve, aggregate duplicate rows, untracked/no-stock.
- `node --test scripts/verify-pos-wave1-mocked-browser.mjs` — **2 PASS / 0 FAIL** actual local Chrome with mocked APIs: (1) scan #3 blocked with stock=2, confirmed bill POST only once, first receipt GET 503, same-invoice GET-only preview recovery with zero new POST; (2) cashier mobile unknown POST response retains original idempotency key and forbids new bill reset until same-key retry, with no false committed message.
- `npm run test:ops` — **18 PASS / 0 FAIL**.
- `npx tsx scripts/verify-retail-qa.ts` — isolated disposable local PostgreSQL created/dropped, migrations twice, full backend **153 PASS / 0 FAIL / 4 environment-gated SKIP**, restored local QA snapshot 28 tables/22 forced RLS PASS.
- `OZZYL_RETAIL_BROWSER_QA=ux npx tsx scripts/verify-retail-qa.ts` — **5 Chrome PASS**, isolated PG.
- `OZZYL_RETAIL_BROWSER_QA=product npx tsx scripts/verify-retail-qa.ts` — **1 Chrome PASS**, isolated PG. A large-batch catalog brand failure did not reproduce in isolated product test.
- `OZZYL_RETAIL_BROWSER_QA=1 OZZYL_RETAIL_BATCH=N npx tsx scripts/verify-retail-qa.ts` for N = 1,2,3,4,5,6 individually — **17 Chrome PASS total** (5+3+2+2+3+2), **0 FAIL**. Each invocation runs migrations twice, backend **155 PASS / 0 FAIL / 4 environment-gated SKIP**, local restored snapshot 28 tables/22 forced RLS PASS. Real Fastify+disposable PG with Chrome, not production merchant/shop traffic.
- One old monolithic 6-file Chrome batch timed out and exposed stale `CSV ডাউনলোড` locator; split batch and correct label verified every spec subsequently passed.
- Shared default `npm run qa:prepare` found pre-existing `handover_read` role grant drift on shared local QA DB; left shared DB untouched. Dedicated disposable PG suites passed.

## Remaining release gates
- Before main integration: verify exact branch tree, source SHA, diff scope, cross-tenant/cashier security and fresh isolated backend + Chrome suite after any additional code change; refresh current `origin/main` without overriding dealer agents. Unknown POST recovery and safe reset have **2/2 mocked Chrome PASS**, but production crash/restart remains uncertified.
- Before ANY production mutation: fresh encrypted live DB+media R2 backup, download/checksum + independently restore production-copy with 23 applied migrations, 24 FORCE-RLS baseline, finance fingerprints and 2-tenant role checks; independently review rollback with 027 partial returns (old image unsafe after new financial events). Run local `npm run verify:release-local` or equivalent full scoped evidence.
- Real authenticated Owner/Cashier production test shop and real physical thermal printer/scanner UAT remains **NOT CERTIFIED**. Main source may be safely merged after qualified source QA, but production GO cannot be invented from mocked hardware.
- OZZYL dealer project, legal/policy and future optional Offline, purchase/supplier, multi-shop remain separate, not part of Wave 1.
