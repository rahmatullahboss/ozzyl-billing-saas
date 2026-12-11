# ERP-BI-01 / A09 — Metric dictionary + source parity (docs-only, discovery slice)

- Agent: A00 direct (docs-only consolidation; no runtime/UI/SQL change)
- Base: `280d1587` (`origin/main`)
- Scope: read-only BI contract map. No ledger mutation, no invented totals, no new endpoint.

## Canonical source anchors (verified by discovery)
- Operational report: `src/app.ts` (`/api/shops/:shopId/reports`, `/reports/events.csv`, `/reports/export.csv`), `src/report-cashflow.ts`, `src/report-event-export.ts`, `src/report-money.ts`.
- Retail analytics: `src/retail/analytics-routes.ts`, `src/retail/analytics-schema.ts`, `src/retail/analytics-service.ts`.
- Product intelligence: `src/retail/product-intelligence-routes.ts`, `src/retail/product-intelligence-service.ts`.
- Customer intelligence: `src/customer-intelligence-routes.ts`, `src/customer-intelligence-service.ts`, `src/customer-intelligence-metrics.ts`.
- Branch/G16 finance: `src/branch/g16-routes.ts`, `src/branch/g16-reports.ts`, `src/branch/g16-finance-report.ts`.
- GL projection (A01-owned): `src/retail/gl-journal-report.ts` (read-only, not certified GL).
- UI: `web/SaaSDashboard.tsx`, `web/ReportInsights.tsx`, `web/native-report-export.ts`.

## Metric dictionary (minimum contract)
| Metric family | Canonical source | Date basis | Money basis | Scope/permission | Unknown vs zero |
|---|---|---|---|---|---|
| Issued sales / void / refund counts | `/reports` POSTED invoices + refund records | Issue date window; all-time outstanding separate | Integer minor units; recorded flow split | Owner + shop scope | Missing value not coerced to zero; show unavailable/unknown |
| Recorded collection/refund/net | `report-cashflow.ts` | Event/recorded dates per export/report contract | Recorded amounts only; `EXCHANGE_CREDIT` noncash separated | Owner + shop scope | Mismatch/overflow fail-closed |
| Event export rows | `report-event-export.ts` | Event-date | Exact BIGINT decimal strings | Owner only | Provider-settled not claimed unless evidence field says so |
| Retail margin/valuation | `retail/analytics-service.ts` | Asia/Dhaka window (max 367d), POSTED only | Original net-of-discount allocation; EXCHANGE_CREDIT not revenue | Owner only, repeatable-read | Unknown cost stays unknown; no estimated valuation |
| Product/customer intelligence | product/customer intelligence services | Service-defined window; repeatable-read | Service-defined minor units | Owner only | No-data != zero |
| G16 branch finance | `g16-reports.ts`/`g16-finance-report.ts` | Branch/source event dates per report | Canonical source-event parity | Owner-only finance visibility / schema gate | Historical NULL branch unattributed, not estimated |
| GL posted journal projection | `gl-journal-report.ts` | Journal/accounting period basis | Posted immutable journal only | Owner-only read | Unbalanced/invalid fail-closed; not certified statements |

## Source parity / BI gaps (genuine)
- No single BI metric dictionary contract in code/UI; semantics are embedded across routes/services.
- No unified management dashboard for branch/product/category profitability, inventory turnover/ageing, stockout, AR/AP ageing, workforce, budget-vs-actual.
- Operational report vs posted GL boundary not consumer-labeled as a BI contract.
- Bounded pagination/query-plan/perf evidence missing for future BI lists.
- A02/A03/A04 data contracts required before AR/AP ageing, workforce, budget-vs-actual BI.

## Next safe slice
- BI-01-DISC-2 (code, read-only): add a single `shared/bi-metric-dictionary.ts` contract + tests mapping existing report/analytics endpoints to labels/date/money/unknown rules; no SQL, no new writers, no UI mutation beyond optional read-only labels.
