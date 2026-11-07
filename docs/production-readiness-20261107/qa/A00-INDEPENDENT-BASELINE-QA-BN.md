# Agent 00 — Independent Local QA Record (Billing SaaS)
**Date:** 2026-11-07 Asia/Dhaka. **Source:** `cd79b2c` (F4 production release documentation); independent A00 isolated candidate worktree `/data/pos/ozzyl-billing-golive-a00-20261107`. This is **baseline pre-refund-candidate** evidence, NOT final tracked-return certification.

## Scope and exact executed commands/results
1. `npm ci --no-audit --no-fund` → PASS (258 dependencies installed).
2. `npm test` against the **preexisting shared local QA DB** initially → 107 tests, **92 PASS / 1 FAIL / 14 SKIP**. Failing Customer API case was POST tracked order 500 with PG 42501 invoice_lines lock privilege. **Not accepted as source regression evidence** without fresh DB confirmation.
3. `npx tsx scripts/verify-retail-qa.ts` at a82e46f with **new disposable PostgreSQL DB**, migration twice, restore → **103 PASS / 0 FAIL / 4 default SKIP**. Same tracked customer order test PASS, showing the previous shared QA DB state was stale/inconsistent with current migrations; no baseline source patch for PG42501 justified. Isolated snapshot restore 22 tables, 17 forced RLS checks, synthetic expense and media-metadata integrity PASS (no actual media bytes, not production-copy or offsite).
4. `npx tsx scripts/verify-tracked-browser-isolated.ts` at a82e46f → **5/5 Chrome tests PASS** with new throwaway PG. Included normal quick bill, partial due/delivery, 320/390px mobile, cashier/owner denial, replay and print preview. Not physical print.
5. `OZZYL_RETAIL_BROWSER_QA=ux npx tsx scripts/verify-retail-qa.ts` at a82e46f → migrations twice, restore, focused PG R01 **1/1 PASS**, Chrome **5/5 PASS** for customer, catalog, stock/staff/delivery, normal refund and receipt/report. Production data untouched.
6. Refreshed current code to `cd79b2c` (source F4 `f174891` already released by other agent). `npx tsx scripts/verify-retail-qa.ts` → **108 PASS / 0 FAIL / 4 SKIP** out of 112, migration twice PASS; 22-table isolated local restore + 17 forced-RLS synthetic checks PASS. New F5 finance-invariant tests were included in the current suite.
7. `npm run qa:retail:specialized` on same current code → **8 PASS / 0 FAIL**: R02 media 4, R06 audit 3, R09 tax (QA only) 1, all synthetic isolated scope.
8. `npm run build` → PASS TypeScript/Vite/API build (non-blocking 622.66 kB Vite chunk warning); `npm run test:ops` → **18/18 PASS**; `npm audit --omit=dev --audit-level=high` → **0 high vulnerabilities**.
9. Production **read-only** probes from host: local `/api/ready` 200, unauthenticated `/api/shops/00000000-0000-4000-8000-000000000000/orders` 401; no merchant auth or money mutation. Public HTTPS automated curl received Cloudflare 403 challenge (`cf-mitigated: challenge`) at first inspection, not proof of app outage.

## Outstanding default SKIP disposition
- Some modules require isolated explicit opt-in environment: independent browser R10 and specialized suites R02/R06/R09. Executed separate dedicated focused browser and specialized modes above; do NOT claim all four default SKIP modules are automatically PASS in the comprehensive suite.
- Four SKIP count remains on `npm test`; enumerate exact test case flags in separate A04 acceptance after frozen RC, not retrospectively.
- Physical device UAT and authenticated isolated live test-shop UAT are entirely independent gates and **not certified**.
- Historical pre/post encrypted R2 production release backups by another agent documented in release67; NOT a fresh predeployment backup for Agent01/02 new code.

## Release decision at this stage
**NO-GO for full-product rollout of new tracked return**, regardless of strong existing baseline, until Agent01/02 implementation, independent A03 finance/A04 E2E checks on exact frozen RC, safe authorized live UAT, real hardware evidence, R2 encrypted backup+isolated full restore and rollback preservation are satisfactorily complete. Never invent UAT or physical PASS.
