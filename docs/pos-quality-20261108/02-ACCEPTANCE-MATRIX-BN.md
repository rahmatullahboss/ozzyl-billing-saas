# POS Quality — Wave 1 Test Matrix / Release Decision

> **Historical initial acceptance snapshot.** Subsequent batches, source merges and production releases are recorded in reports 03–14. The latest effective status, evidence and unverified operator tests are in [15 — Current POS Status and Merchant UAT](15-CURRENT-POS-STATUS-AND-MERCHANT-UAT-BN.md). The original cells below are deliberately preserved as historical observations.

| Scenario | Expected | Actual |
|---|---|---|
| Tracked onHand 2, first/second scan | Add | PASS — mock Chrome + unit, not live |
| Tracked onHand 2, third scan | Reject, show Bangla stock error, cart unchanged | PASS — mock Chrome + unit, not live |
| Product appears on two separate rows with totals at max | Further scan rejected | PASS — pure helper unit; UI E2E not run |
| Nontracked product multiple scan | Allowed, no false stock block | PASS — pure helper unit; UI E2E not run |
| Scanner concurrent keypresses, request guard | No duplicate unintended add | Not yet executed |
| Successful POST + failed receipt GET | No second POST; saved notice + GET retry action | PASS — mocked Chrome/Vite, not real DB |
| Retry GET succeeds | Print preview opens for same bill | PASS — mocked Chrome/Vite, not real DB |
| Unknown POST outcome | Preserve original idempotency request, not success | Not yet executed |
| Owner/Cashier + tenant permission, unchanged | No new permission gap | Not yet executed |
| Mobile 360px and desktop | CTA clearly visible; no clipped text | Not yet executed |
| Billing + due/refund reports and receipt | No regressions | Not yet executed |
| Local Fastify/PG source + restore | Exact-current SHA and encrypted copy tested | Not yet executed |
| Physical scanner & printer UAT | Signed evidence required before scale | Not yet executed |

## Code changes and verification (source branch, not deployed)
- Branch base `77afa406c86feb79fb9aa819843761aaab3ce183`; wave-1 application commit `0aac4dd31ce5f44a9d226143109d8577ced252ec`.
- `web/retail/pos-stock-guard.ts`: aggregate cart tracked-stock check; `tests/pos-stock-guard.test.ts` 5 unit tests.
- `web/main.tsx`: synchronous scanner-flight guard and backed cart aggregation; committed POST separates receipt GET errors; saved bill ID and retry receipt GET without repeat POST.
- `web/BillingWorkspace.tsx`: disable second checkout while confirmed bill awaits explicit next-bill reset; visible recovery.
- Isolated non-production QA scratch at `/data/pos/ozzyl-billing-pos-quality-qa-20261108`; copies fetched from exact branch GitHub blobs, NOT work on production DB or other agent branch.
- Command from isolated Fastify project worktree: `node --import tsx --test ../ozzyl-billing-pos-quality-qa-20261108/tests/pos-stock-guard.test.ts` — **5 PASS, 0 FAIL**.
- Command: `node --test ../ozzyl-billing-pos-quality-qa-20261108/tests/pos-source-syntax.test.mjs` — **5 PASS, 0 FAIL** (TypeScript parse diagnostics on 4 copied files and receipt path static check; NOT runtime E2E).
- Command: `node --test ../ozzyl-billing-pos-quality-qa-20261108/tests/pos-overlay-typecheck.test.mjs` — **1 PASS, 0 FAIL**. TypeScript compiler overlaid 4 branch files into isolated Fastify source; 164 roots/639 files, **0 type diagnostics**. This is **overlay typecheck**, not a full exact-branch build.
- Synthetic Chrome browser run with Vite overlay of exact GitHub branch files: `node --test ../ozzyl-billing-pos-quality-qa-20261108/tests/pos-mocked-browser.test.mjs` — **1 PASS / 0 FAIL**. This drove Chrome UI with mocked API: first 2 scans added, third blocked at stock=2, acknowledged POST exactly once, receipt GET first returned 503, click `রসিদ আবার খুলুন` succeeded via GET only with **zero additional POST**. Mocked browser is **not** original Fastify/PostgreSQL integration or live shop certification.
- Portable in-repository executable `scripts/verify-pos-wave1-mocked-browser.mjs` committed for Agent 00 (command `node --test scripts/verify-pos-wave1-mocked-browser.mjs`). Exact repository checkout run of this portable script: **SKIP — not yet run**; overlay QA already demonstrates equivalent scenario.
- Actual API/PostgreSQL full integration and exact-branch Vite production build: **SKIP — not run**; hardware/mobile 390px/merchant UAT: **SKIP — not run**; production backup/restore/deploy: **NOT STARTED**.
- Scoped comparison to base: 7 changed files, no Dealer Program/merchant schema/financial server migrations touched.

## Pending review before integration
1. Run full `npm run verify:release-local` in a **clean current-main + wave1 code** worktree with synthetic Fastify/PostgreSQL test DB; measure partial refund/receipt regressions.
2. Add/execute Playwright browser test intercepting successful bill POST then receipt GET failure; assert saved-bill notice, GET-only recovery, no duplicate POST; test unknown POST outcome still same idempotency key.
3. Re-run independent code review, UI keyboard/mouse/mobile 360px, physical print and dedicated original-owner release controls. No release without full backup/restore gate.

Never change test cells to PASS without exact command, SHA, environment and evidence. Until full integrated browser, recoverability and production safety gates: **NOT APPROVED FOR PRODUCTION**.
