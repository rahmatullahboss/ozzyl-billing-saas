# A00 EMI Full-Shop Report — isolated delta and QA handoff
Date: 2026-11-16
Base: integration/a00-electronics-showroom-20261116 (36 commits ahead of GitHub main).
Branch: task/pos-a00-emi-fullshop-report-20261116.
Status: SOURCE DELTA READY FOR A00 REVIEW. NOT MERGED INTO INTEGRATION OR MAIN. NOT DEPLOYED.

## Change
- src/showroom-emi-repository.ts: replace first-100 plan aggregation with stable keyset plan-ID scanning in batches of 100; calculate all active agreements, keeping readEmiPlan canonical financial authority.
- src/showroom-emi-report.ts: BigInt accumulator for due today, overdue, next 30 days and aging buckets, exact integer conversion with overflow rejection.
- tests/showroom-emi-report.test.ts: 151-plan aggregate, cancelled exclusion, aging buckets, unsafe overflow and invalid dates.

## Local narrow evidence
- 5/5 PASS: tsx --test tests/showroom-emi-report.test.ts (isolated source-copy test only).
- TypeScript strict noEmit for new helper: PASS.
- Existing combined A00 tests, real PG18 >1000 performance, browser and Android regression: NOT RUN for this delta.

## A00 gates before adoption
1. Independently compare against current A00 integration HEAD; preserve concurrent work.
2. Verify PostgreSQL keyset with real 101/1000+/2000+ plans, mixed ACTIVE/CANCELLED/SETTLED, same created_at ties, reschedules, returns and invoices with large values.
3. Measure query count/latency. This patch reads each plan through existing canonical readEmiPlan and may be O(plan count * several queries); add a reviewed query optimization if unacceptable.
4. Confirm report snapshot consistency under concurrent collection, recent inserts and rescheduling (appropriate transaction isolation), tenant RLS and owner permission.
5. Run focused PG18 finance and report API QA. If passes, integrate non-force; feature remains OFF until global A00 release gates pass.
6. EMI 100-plan display warning only disappears when API correctly returns partial=false and scope=ALL_PLANS; no synthetic grand-total claims.

Do not touch numbered SQL or production.
