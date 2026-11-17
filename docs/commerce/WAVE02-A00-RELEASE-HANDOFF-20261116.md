# WAVE-02 — G11/G12/G13/Retail Analytics final integration handoff

**Date:** 2026-11-16
**Repository:** rahmatullahboss/ozzyl-billing-saas
**Task branch:** `task/wave02-final-integration-20261116`
**Initial canonical main:** `58977612f274a9f42e10a4d84e90714545a99ad2`
**Reviewed A00 Wave-02:** `integration/a00-pos-wave2-reviewed-20261116` at `5c23fbef60de9bbc04b9e2df121deef69f8cb3e0` (draft PR #50)
**Runtime/tested integration SHA:** `7a4896a74c5455f36f339949fe9357e998da0986`
**Status:** task-branch integration and targeted tests only. **NO main merge, NO production deployment, NO live database changes.**

## Existing-first integration

The reviewed A00 tree was merged into a dedicated worktree based on the latest confirmed main, with no source conflicts. No alternative invoice, financial, refund, coupon or stock writers were created.

- **G11 actual checkout:** The one canonical `POST /api/shops/:shopId/bills` coupon quote in `src/app.ts` now passes authoritative product IDs and calculated line totals. The existing scope repository independently checks tenant-scoped catalog/product categories and exact eligible subtotal under transaction locks. The existing all-items 065 coupon path remains compatible.
- **G11 loyalty and referral:** Reused original transactional customer policy, point lots, active-membership checks, idempotency, redemption/refund compensation and Owner read-only dashboard; no independent points writer.
- **G12 cart:** Reused the original versioned, expiring non-financial draft repository and the shared Web/Capacitor Hold editor. Mounted the existing Owner-only, session-bound bounded expiration/PII purge endpoint behind the same `OZZYL_G12_HOLD_ENABLED` OFF-by-default gate. Draft remains `DRAFT_ONLY`, never a sale or stock reservation. Resume always requires a new canonical checkout with fresh stock/price/role validation.
- **G13:** Reused owner manual Bank/MFS statement, matching, reversible evidence and exception UI. Provider registry remains empty and provider verification/settlement disabled; operator evidence cannot change posted payments, refund or stock.
- **Analytics:** Reused movement-date Product Intelligence, RI05 cost provenance, RI06 verified gross-margin (not net profit), daily/monthly grouping and CSV. Unknown cost remains UNKNOWN, not zero or synthetic profit. A source window of more than 1000 invoices returns `TOO_LARGE` without unverified aggregates or CSV.

## Source and release boundary

- No numbered migration was registered or historical SQL rewritten. Canonical manifest remains 72 entries through 086. G12 provisional 070, G13 provisional 074, G11 coupon scope and G11 loyalty candidates are **NOT registered**.
- A00 must own collision-free forward-only migration reservations, checksum+replay proof, restricted SQL writer grants/FORCE RLS, and controlled staged feature enablement.
- `G11_COUPON_ELIGIBILITY_SCHEMA_PRESENT`, `G11_LOYALTY_SCHEMA_PRESENT`, `G11_LOYALTY_MANAGEMENT_ENABLED`, `G11_LOYALTY_POSTING_ENABLED`, `G11_COUPON_POSTING_ENABLED`, `OZZYL_G12_HOLD_ENABLED`, `OZZYL_G13_EVIDENCE_ENABLED` and `VITE_G13_RECONCILIATION_ENABLED` must remain as configured/off pending explicit A00 approval. A code merge is not activation.
- Existing invoice stock/discount/financial writers, auth and customer master were preserved; contested A00 G10/G16/MUS shared files and unowned SQL slots were not independently modified.

## Targeted QA executed on the combined source

| Test | Result | Real vs mock scope |
|---|---|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | PASS | Local dependencies |
| `npm run typecheck` | PASS | Combined TypeScript |
| `npm run build` | PASS | Vite + Fastify; existing chunk/Rollup annotation warnings |
| 11 focused G11/G12/G13/RI06 unit/contract files | **93 PASS / 0 FAIL / 0 SKIP** | Contracts/in-memory mock plus source-bound pure functions |
| `agent06-g12-070-pg18.mjs --isolated-only <SHA>` | **14 groups PASS** | Disposable Docker PG18: 72 canonical migrations, provisional 070 only, owner/cashier and cross-shop FORCE RLS, concurrent CAS, quota, expiry, duplicate keys, no financial writes |
| `agent12-a00-g12-effective-role-pg18.mjs --isolated-only` | **52 auth checks PASS (20 positive/32 negative), 9 escalation denials PASS** | Signed-in real Fastify and real PG18; session lifecycle, role revocation, CSRF, two-shop isolation, SQL privileges |
| `OZZYL_G13_BROWSER_QA=1 node --import tsx scripts/verify-g13-isolated-qa.ts` | **8 PG18 finance/API tests PASS; 1 genuine Chromium E2E PASS; 0 FAIL/SKIP** | Disposable PostgreSQL 18, 72 forward migrations+72 checksum replay skips, isolated unregistered 074; genuine Owner/Cashier manual import/match/reversal, no provider verified claim or posting |
| `node --import tsx scripts/verify-agent07-margin-pg18.mjs` | **1 PG18 COGS/tenant-role test PASS** | Disposable PG18, 72 forward migrations+72 replay skips, original sale/return cost evidence |
| `node --import tsx --test scripts/agent06-g12-two-device-browser.mjs` | **1 PASS** | Two Chromium contexts, mocked HTTP; no checkout posted |
| `node --import tsx scripts/verify-g11-loyalty-browser.mjs` | **PASS**, 390/768/1280 viewport | Mocked browser API; not genuine customer financial API |
| 1001-invoice bound in `tests/ri06-daily-monthly-service.test.ts` | **PASS** | Mocked PG metadata shows `TOO_LARGE` and zero source-detail scans; NOT 1001-real-invoice benchmark |
| `git diff --cached --check` | PASS | Reviewed integration and local patch |

The G13 local QA port initially had no PostgreSQL listener, so an earlier preliminary invocation failed with `ECONNREFUSED`. A separately labelled, loopback-only disposable PG18 container was started; the same G13 runner then passed the PG18 and real browser checks. Both G13 and RI containers were stopped; all per-run QA databases were dropped.

## Explicit unresolved release blockers and SKIP reasons

1. **Migration/feature activation HOLD:** A00 must reserve real slots for candidate schemas, check other active A00/G10/G16/MUS reservations, run populated snapshot rehearsal and verify effective restricted issuer permissions. No live migration or feature flags were changed here.
2. **Scoped-coupon end-to-end signed-in checkout:** The canonical line bridge is implemented and compiled, and scoped predicate/tenant tests pass. A full combined *real PG18* checkout against activated G11 scope SQL is **NOT RUN**; it remains an A00 candidate-activation gate. Existing tracked-order coupon with partial return is deliberately ineligible; never silently claim that case covered.
3. **Large-scale retail performance:** 1001+ invoices are safely rejected by the bounded verified-margin scan; a real populated 1001+ invoice `EXPLAIN (ANALYZE, BUFFERS)`, an indexed unbounded alternative, and durable large-shop report/export are **NOT CERTIFIED**. Do not fabricate historical cost. Supplier-return / certain full refund physical cost evidence remains UNKNOWN.
4. **Physical Android and external credentials:** Android installation/restart and device hardware not run; shared React/Capacitor path compiled and browser-smoked. Bank/bKash/Nagad provider contracts, credentials, signing and remittance settlement are unavailable; provider-dependent reconciliation and external fund movement remain OFF.
5. **Live release:** No production database, external provider, main branch or service was mutated. A00 alone coordinates approved rollout and existing scheduled DB+media backup/read-only recovery proof at *actual live cutover*, not as a repetitive development test.

## A00 handoff

Review this task branch against current main and concurrently owned A00 numbered migrations and shared routes. Accept the G11 canonical checkout bridge and G12 guarded retention endpoint only with corresponding candidate schema authorization. Reuse this exact-SHA targeted evidence where dependencies are unchanged, add the missing real scoped-coupon checkout and >1000-invoice performance evidence, and run hardware acceptance only when a native Android release is actually required. Merge to main and deploy only through a separately approved A00 decision.
