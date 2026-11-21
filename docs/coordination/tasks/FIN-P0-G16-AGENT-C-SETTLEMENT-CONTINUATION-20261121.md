# Agent C Finance settlement continuation — 2026-11-21

**Release status: HOLD — tested implementation slices, not full 15-point acceptance.**
Branch: task/g16-fin-agent-c-settlement-20261121.
A00 upstream base reviewed and merged: 29e1e96e via 1db02a7b.
Agent C commits: 1e7676b7 (period reconciliation), 2dca3cd2 (supplier physical cash settlement), 30865d862c36a5b3fd76edca9d9158da7c323aa1 (branch verified COGS and margin).

## Delivered
- Original branch event-date report/UI: Dhaka boundaries; separate immutable issue branch and actual payment/refund/drawer branch; historical NULL source explicit; count and minor-unit reconciliation with shop totals; exchange credit classification separated from cash. Period report does not claim historical as-of due or net profit.
- Original AP payment and supplier refund receipt optionally link to confirmed physical drawer evidence atomically, using existing cash_drawer_events. Exact shop/source/actor/active shift/cashier and branch authority, new-source transaction provenance, unique source, funds cap, idempotent retries and close serialization. Legacy recorded-only mode remains available; manual bank/mobile references never become verified settlement.
- Supplier purchase and cash-shift UI expose explicit settlement, original receipt/source, event actor, cashier and branch. No new general money ledger. Actual supplier drawer outflow and inflow also appear as separate branch-period classes.
- Owner-only branch-margin API and UI use canonical RI06 cost evidence, original issue date/branch and same snapshot return history. Exact page subtotal, coverage and pagination; unknown valuations remain null, never zero-filled. Period total/net profit not asserted; no materialized cost backfill.

## Proposed candidate (not admitted)
sql/candidates/g16_original_supplier_cash_settlement_UNNUMBERED.sql
SHA256: a90723b57014dddcc894f4dbee8a9e0afce3a292b2bcb3ca7e4893b9c215ce64
Tested atop the 21 upstream staged candidates. Original numbered migration ledger still 87. E/A00 must reserve a unique number and independently review role/ACL, manifest and integration order. No production migration or deployment.

## Fresh QA
- 50/50 combined Finance and RI06 unit/regression tests; TypeScript PASS; diff check PASS.
- Disposable PG18, port 55925: original supplier source and HTTP actual cash settlement test groups 4/4 PASS (insufficient/invalid shift rollback, same-key concurrency, actual supplier refund receipt, closing race, source-linked history/report and forgery denial).
- Disposable PG18, port 55925: original period/branch-margin HTTP test groups 3/3 PASS (Dhaka midnight and historical NULL, tenant/owner access, paid tracked order and partial delivery/full return with different refund branch; original cost evidence produced 200 revenue, 80 COGS and 120 margin in original issue branch while unknown returned invoice remained unresolved).
- Earlier Agent C runtime 36/36 at earlier source; not represented as rerun at this HEAD. A00 separately implemented protected handover UI, paid unhanded full return, ordinary PCS full return and original COGS recovery; preserve those implementations. New UI has typecheck, not browser/device acceptance.
- Reproduce: node --import tsx --test tests/g16-finance-report.test.ts tests/g16-finance-period.test.ts tests/g16-supplier-settlement-evidence.test.ts tests/ri06-margin-service-line-reconciliation.test.ts tests/ri06-product-margin-allocation.test.ts tests/ri06-verified-gross-margin.test.ts tests/ri06-margin-page-csv.test.ts
- After staging the 21 A00 candidates and the supplier candidate in an isolated g16qa PG18 DB, A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=<owned 55xxx port> node --import tsx scripts/agent-c-g16-finance-period-http-qa.ts. Supplier script stages its candidate on a fresh staged base; do not rerun installation against an already installed candidate.

## Remaining integration gates
- B reviewed tip 1457fd4a (exact serial full/supplier returns); D reviewed tip c004629b (PCS quarantine/release). A00 must merge these exact implementations with C's changes and verify compatible receipt/branch/role contracts.
- ACTIVE item-level partial returns and paid terminal cancellation after previous partial credit still need the original restricted physical writer and exact serial disposition. Partial return credit/refund arithmetic already exists in original repository; do NOT bypass the guard or use legacy stock adapter. A repeated RELEASE must have immutable unique per-return-line identity, not reuse initial invoice-line RELEASE identity. Reconcile cumulative delivered/returned/reserved history and prohibit duplicate recovery. Full return is not a substitute for this path.
- External bank settlement evidence/provider verification remains unimplemented. Do not mark manual references verified. Customer return-linked payment reversal/exchange-credit origination must be certified with the remaining writer; existing read-side classification alone is not acceptance.
- Full combined customer refund/collection/shift closure race and target sequence including item partial return then paid terminal cancellation and handover are NOT certified here. Supplier settlement race and earlier handover are independently tested. Historical as-of due and complete period valuation are not certified.
- A00 owns final merge, migration admission, independent certification, browser/device and deployment. Keep fail-closed unsupported scope intact; no main or production changes made by C.
