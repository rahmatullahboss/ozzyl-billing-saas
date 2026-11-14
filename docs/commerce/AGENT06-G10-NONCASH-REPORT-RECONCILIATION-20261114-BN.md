# Agent06 G10 Noncash Financial Reporting — A00 Integration Handoff

**Prepared:** 2026-11-14  
**Exact base:** `62a78f9d446acce31659e363f24290884598d9e1`  
**Isolated branch:** `task/agent06-g10-noncash-reporting-20261114`  
**Owner:** A00 retains exclusive integration, migration allocation, runtime activation and release authority.

## Scope, safe defaults

This changes the **seven A00-audited financial/report consumers** only. It reuses the already A00-integrated canonical G10 writers, provisional SQL 079, G12 retention and existing Fastify/React apps. It does **not** add a financial writer, change original immutable evidence, mount G10 exchange/ G12 retention APIs, register 079 or 070, enable either feature flag, alter production DB, call providers or deploy.

- `src/app.ts`: owner dated finance dashboard and both CSV variants classify `EXCHANGE_CREDIT` by method. Physical collections and manual refund totals exclude it; physical refund event count also excludes it. Billing receipts print only actual payment/refund method lists, preserve all-method balance arithmetic, and expose separately applied/released internal credit. Event CSV adds signed internal allocation. Issue-date historical sold invoice rows do not double-count original partial return-credit.
- `src/order-delivery-repository.ts`: physical received and refund totals exclude paired exchange offsets, while original `paid_minor`/return-credit/refund-liability and due balances still include them. Adds additive internal allocation reporting.
- `src/report-event-export.ts`: immutable event source identities retained; `EXCHANGE_CREDIT_APPLIED` is not `COLLECTION`; `EXCHANGE_CREDIT_RELEASED` is not `REFUND_RECORDED`. Signed internal allocation +N/-N is separate from canonical original `CREDIT_ADJUSTMENT`, so no double subtraction.
- `src/report-cashflow.ts`: strict physical method whitelist, BigInt-safe aggregate checks, wrong-method fail closed, and zero-internal backward-compatible response shape.
- `src/customer-routes.ts`: owner-only statement physical collection/refund and history separate from credit allocations; immutable paid/due remains all-method; account cross-shop/cashier denial preserved.
- `src/retail/analytics-service.ts`: exact **invoice-level before-category-filter** net-of-discount (including final-line remainder) and immutable returned-line credit/quantity, so original returned product revenue is reduced once while replacement revenue represents a genuine new invoice. A physical return affects current as-of-snapshot net sold units and product revenue; never subtract the paired G10 payment/refund again. Tax is excluded from product sales; negative credit/quantity evidence rejects instead of distorting results.
- `src/retail/ri06-verified-margin-service.ts`: total canonical refund balance remains authoritative for invoice validation, actual refunds and internal offsets exposed separately, must reconcile exactly; canonical return-credit and physical recovered COGS still deducted once, never an additional imaginary cash refund. Unknown COGS remains **UNKNOWN**, not fake zero.

**Test files modified/added:** `scripts/agent06-g10-079-real-pg18.mjs` extends existing exact canonical writer PG18 test with all seven actual report readers, real cookie-auth HTTP/Chromium, integer/units/tax/coupon, screenshot-independent totals and negative cases; `tests/agent06-g10-report-noncash.test.ts` adds cashflow leakage/overflow/legacy compatibility unit tests. Existing A00-integrated G12 code and candidate SQL 070/079 are unchanged.

## Reconciliation rules

For sale A (original) of 2 × 5,000 = 10,000 poisha paid MANUAL_MOBILE, one physical item returned, `invoice_order_partial_returns.credit_minor=5000` and a canonical immutable `refund_records(method='EXCHANGE_CREDIT',amount_minor=5000)` balance offset. Replacement sale B of 6,000 poisha creates `invoice_payments(method='EXCHANGE_CREDIT',amount_minor=5000)` and **actual** MANUAL_MOBILE 1,000. All events in a single original idempotent transaction. Final report must distinguish:
- Invoice gross sales issue snapshots 16,000, original adjusted 5,000 + replacement 6,000 = net product revenue 11,000.
- Real original 10,000 mobile + replacement additional 1,000 mobile = **11,000 actual receipts**. **0 actual manual refunds.**
- Internal offset **5,000 applied** to replacement invoice and **5,000 released** from original invoice. Internal signed net = 0. It must never appear as cash, bank or mobile settlement or a second `CREDIT_ADJUSTMENT`.
- Original invoice remains balance-consistent: netReceived 5,000, adjustedTotal 5,000, due 0. Replacement balance netReceived 6,000 (5,000 internal + 1,000 real), due 0. Original posted historical invoice, receipt, stock events are immutable; no update to original prices/payment rows.
- Gross margin is **not** claimed known if COGS evidence is missing; actual return stock and future replacement inventory cannot be priced by current product cost as historical source without evidence.

## Full 60-row expected / actual reconciliation matrix

One **real PostgreSQL 18** synthetic tenant and restricted SQL roles, 65 canonical applied migrations, provisional 079 **applied only to disposable Docker**. The actual existing `returnPartialTrackedOrder`, `createOrder`, reservation/handover/physical stock writers execute in one PG transaction, not mock ports. All seven read-model consumers and authenticated `buildApp()` use actual PostgreSQL rows, RLS and sessions.

| Consumer | Field | Expected | Actual |
|---|---|---:|---:|
| Order report | grossIssuedMinor | 16000 | 16000 |
| Order report | receivedMinor | 11000 | 11000 |
| Order report | creditAdjustedMinor | 5000 | 5000 |
| Order report | refundRecordedMinor | 0 | 0 |
| Order report | recordedNetFlowMinor | 11000 | 11000 |
| Order report | internalCreditAppliedMinor | 5000 | 5000 |
| Order report | internalCreditReleasedMinor | 5000 | 5000 |
| Order report | outstandingMinor | 0 | 0 |
| Event export | physical collected | 11000 | 11000 |
| Event export | physical refund | 0 | 0 |
| Event export | original credit adjustment | 5000 | 5000 |
| Event export | signed internal allocation net | 0 | 0 |
| Event export | applied-kind event count | 1 | 1 |
| Event export | released-kind event count | 1 | 1 |
| Product analytics | original remaining quantity | 1.000 | 1.000 |
| Product analytics | original net revenue | 5000 | 5000 |
| Product analytics | replacement quantity | 1.000 | 1.000 |
| Product analytics | replacement net revenue | 6000 | 6000 |
| Product analytics | daily net product revenue | 11000 | 11000 |
| RI06 verified margin | internal refunded-balance offset | 5000 | 5000 |
| RI06 verified margin | actual recorded refund | 0 | 0 |
| RI06 verified margin | unknown COGS not faked as zero | UNKNOWN | UNKNOWN |
| Owner report | grossIssuedMinor | 16000 | 16000 |
| Owner report | collectedMinor | 11000 | 11000 |
| Owner report | refundRecordedMinor | 0 | 0 |
| Owner report | internalCreditAppliedMinor | 5000 | 5000 |
| Owner report | internalCreditReleasedMinor | 5000 | 5000 |
| Owner report | outstandingMinor | 0 | 0 |
| Owner report | creditAdjustedMinor | 5000 | 5000 |
| Cashflow | physical net | 11000 | 11000 |
| Cashflow | internal applied | 5000 | 5000 |
| Cashflow | internal released | 5000 | 5000 |
| Cashflow | physical method | MANUAL_MOBILE | MANUAL_MOBILE |
| Original receipt | actual collected | 10000 | 10000 |
| Original receipt | physical recorded refund | 0 | 0 |
| Original receipt | internal released | 5000 | 5000 |
| Original receipt | internal applied | 0 | 0 |
| Original receipt | refunded balance allocated | 5000 | 5000 |
| Original receipt | netReceivedMinor | 5000 | 5000 |
| Original receipt | dueMinor | 0 | 0 |
| Replacement receipt | actual collected | 1000 | 1000 |
| Replacement receipt | physical recorded refund | 0 | 0 |
| Replacement receipt | internal released | 0 | 0 |
| Replacement receipt | internal applied | 5000 | 5000 |
| Replacement receipt | refunded balance allocated | 0 | 0 |
| Replacement receipt | netReceivedMinor | 6000 | 6000 |
| Replacement receipt | dueMinor | 0 | 0 |
| Original receipt | fake refund list items | 0 | 0 |
| Replacement receipt | listed actual payments sum | 1000 | 1000 |
| Customer statement | physical collection | 11000 | 11000 |
| Customer statement | physical recorded refund | 0 | 0 |
| Customer statement | internal applied | 5000 | 5000 |
| Customer statement | internal released | 5000 | 5000 |
| Customer statement | original credit adjustment | 5000 | 5000 |
| Customer statement | physical recorded net | 11000 | 11000 |
| Customer statement | due | 0 | 0 |
| Customer statement | adjusted active sales | 11000 | 11000 |
| Customer history | internal applied event count | 1 | 1 |
| Customer history | internal released event count | 1 | 1 |
| 390×844 Chromium + real Fastify | Owner actual collected | 11000 | 11000 |

The test also directly verifies physical `cash_drawer_events` count **0** in a MANUAL_MOBILE exchange. This is independent of the 60 table rows.

## PG18 / HTTP / browser and wider regression results

Run in isolated A00 exact-base local Git worktree, no production DB:
```
node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only <EXACT_CHECKOUT_SHA>
node --import tsx --test tests/agent06-g10-report-noncash.test.ts tests/report-cashflow.test.ts tests/ri06-keyset-scale.test.ts tests/ri06-margin-service-line-reconciliation.test.ts tests/ri06-period-comparison.test.ts
npm run build
node scripts/a00-audit-g10-release-scope.mjs
```

Most recent **complete real PG18 report-writer run** at SHA `f1047ca65ca7b59d4b2af552042cff1a9d47a54b`: **60/60 report matrix PASS**, **26/26 PG18 named checks PASS** including Owner real-auth HTTP + actual 390×844 Chromium negative access. Further code changes after that SHA were strictly legacy unit fixture compatibility / physical aggregation overflow guard / unit test; **A00 should rerun the exact final SHA**. Specific real-case coverage:
- Partial/full tracked quantity, discounted one-poisha rounding, fractional KG product return/stock and net sales as-of-report, original untracked and cheaper replacement fail closed.
- Concurrent identical-key replay and **different-key same-original** simultaneous requests: one commits; duplicate denied.
- Wrong shop and revoked owner/cashier denied, stale browser session denied, real replacement invoice fail after return stock restore **full rollback**; refund trigger failure rolls back; stock shortage no posted money.
- Original 065 coupon-redemption attachment and active tax policy **fail closed** with zero G10 mutations.
- Real signed-cookie Fastify owner report, receipts, customer report and both CSV endpoints; cashier/foreign tenant/expired cookie fail with 403/401; no spoofed owner header. Browser accesses real Fastify/PG, not mocked REST.
- Verified separate paired noncash SQL `g10_classified_financial_events` PG18 `security_invoker` view, no generic `ozzyl_app` write/SET ROLE; no real provider refund asserted.

Unit regression:
- Targeted cashflow/RI06 G14 tests (after compatibility fixes) **25/25 PASS**, 0 SKIP.
- `npm run build` **PASS** after seven consumer edits but before latest small compatibility diff; rerun at final exact SHA.
- Single whole `node --import tsx --test --test-reporter=dot tests/*.test.ts` on standalone QA worktree **FAIL 6**; do not claim full-suite green. Four tests require separate live localhost Auth Control writer and legacy special QA DB; `tests/retail-analytics.test.ts` still builds a 001–016+029 legacy schema missing required canonical partial-return tables; `tests/order-delivery-api.test.ts` encountered pre-existing 029 namespace collision in its shared QA database. No migration/legacy source was changed to mask this. A00 has already independently passed six-shard regression on the base SHA, but **new combined-SHA six-shard verification remains required**. Report the six older harness failures as **UNRESOLVED/NOT ACCEPTED**, not unconditionally unrelated defects.
- `scripts/a00-audit-g10-release-scope.mjs` returns `missingFinancialClassifiers:[]`, reviewed surfaces `7`, flags OFF/manifest unregistered. It deliberately exits **2** with `G10_G12_RELEASE_HOLD`: source mentions alone are never financial certification.

## Required A00 merge/release gates

1. Independently reconcile the seven shared files against latest A00/master and optional barcode/auth branches; **do not blindly overwrite**. Diff is intentionally limited to these seven plus one existing PG test, one new focused unit test, this handoff doc.
2. Re-run exact final combined-SHA 079 real PG18 and release-scope audit, authenticated owner/cashier reports, account switch/session revocation and both CSVs. A00's verified six-shard regression remains the authority, including properly isolated Auth-Control/PG18 role/DB fixture setup. Review all payroll/SaaS non-POS report queries only for regressions, do not broaden G10 into new ledgers.
3. Finance approval of cross-period original and replacement event dates and of zero-cost/unknown COGS. Maintain actual collection and original credit adjustment as separate columns. Do not claim physical PSP/bank settlement from manual receipt metadata.
4. **No version/number registration** of provisional 079 or G12 070 until A00/Auth authorization. G10 posting feature remains OFF; G12 Hold/purge remains OFF. No production migration, merge, activation or deploy on this branch.

**Open product-policy limitations:** cheaper replacement (requires explicit split physical refund), original tax-on, original coupon evidence, ordinary untracked sale and second exchange on same original all remain fail-closed in the existing canonical writer. No new financial writer has been introduced. No live settlement, provider refund, warehouse job or prod DB was touched.
