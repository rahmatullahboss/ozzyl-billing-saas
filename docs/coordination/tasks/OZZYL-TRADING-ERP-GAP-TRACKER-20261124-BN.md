# Ozzyl ERP — Trading, Wholesale & Distribution gap tracker
**24 Nov 2026 · Parallel to POS commercial qualification, not a dependency of ordinary POS.** Initial evidence triage, not exhaustive audit. Reuse existing source; classify each row from main, A00, all related task branches and actual changed paths. Record owner, base/head SHA, canonical writer, gap, dependencies, tests and release status. No duplicate engines.
| ID | Module | Source/evidence lead | ERP acceptance |
|---|---|---|---|
| E01 | Organization/branch/warehouse/roles | G16 QA-only/partial | tenant/company/location authority, opening, scoped roles and reports; P01/P10 |
| E02 | Multi-unit, pack, wholesale prices, scale | MUS/G16/scanner QA-only | conversion/pack/repack/mixed bundle, tier prices, immutable snapshots, correct historical return |
| E03 | Quotation→Sales Order→Delivery→Invoice→Collection | tracked order/reservation; quote gap unverified | draft no posting, partial fulfillment/backorder, credit limit, approvals, original customer statements and returns |
| E04 | Requisition/RFQ→PO→GRN→supplier invoice/payment | existing purchase/GRN/AP/returns; advanced gap unverified | approvals, partial GRN, matching, landed cost, supplier advance/aging/reversal |
| E05 | Warehouse/transfer/replenishment | G16/pack staged | dispatch/receive/in-transit, scoped custody, counts, loss/quarantine and cost conservation |
| E06 | Distribution | merchant distribution gap unverified; dealer platform distinct | territory, sales reps/routes, customer price list, orders, challan, delivery/collection/return, credit and reconciliation |
| E07 | Full accounting | existing payment/cost/expense/journal evidence; full GL unverified | chart of accounts, openings, balanced journal, posting policy, AR/AP, bank/cash reconcile, period lock/reversal; same canonical source |
| E08 | Finance/MIS | partial reporting parity | trial balance, balance sheet, P&L, cash flow, branch/cost-center, aging, historical WAC/COGS; disclose unknown cost |
| E09 | Electronics | serial/EMI/warranty QA-only/partial | ACTIVE original serial exchange (equal/upgrade/downgrade), original finance/EMI and hardware acceptance |
| E10 | Pharmacy | FEFO and five staged successors | reserve/partial release/handover/expiry/inspected return, concurrent claimed lots, supplier return/quarantine, exact refund/COGS and regulated operator |
| E11 | HR/basic payroll | POS coverage unverified; HMS reference | employees, attendance, shift, OT/deductions, pay, original GL posting; statutory verification |
| E12 | CRM | customer intelligence/marketing partial | leads, pipeline, tasks, price/segment, consent and opt-out |
| E13 | Storefront/digital invoice/courier/loyalty/SMS | partial/external holds | actual provider reconciliation, DNS/TLS, consent, accurate fulfillment/refunds; opt-in |
| E14 | Currency/offline/regulatory | open/external | exact FX ledger, offline secure journal/replay/revocation, VAT/NBR review; no claim before approval |
| E15 | Performance/infra | Fastify/PG18/VPS | profiling, worker/report separation, scaling evidence, documented RPO/RTO and restore |
| E16 | ERP release | OPEN | real distributor and multi-branch pilot, opening balances, end-to-end procure-to-pay/order-to-cash/return/period close, independent QA |

## Priorities and dependencies
Trading core E01–E08 + E15/E16: E01/E02 before E05; E03/E04 reuse P03–P05; E06 depends on E03/E05; E07 uses all original POS/ERP financial events; E08 after E07. E09/E10 separate specialist releases, existing work continues. E11–E14 advertised/contracted extensions, not blanket Trading ERP blockers unless dependency. Manufacturing/BOM/MRP, restaurant KOT, project accounting and full enterprise multi-company consolidation later discovery.
Old ADV mapping: ADV01/02→E01/E02/E05; ADV03/04/05→E10; ADV06/08→E09; ADV07/09→P05/P06/P07 and E07/E08; ADV10/11/13→E13; ADV12/14→E14. Shared fixes essential for ordinary POS remain POS P0.
A00 coordinates Agents 1 stock, 2 electronics, 3 finance, 4 pharmacy, 5 independent QA, 6 migrations; preserve existing work. New ERP modules only after source-first gap audit. Maintain POS compatibility, no second GL/stock/identity. ERP GO only verified marketed workflows, exact SHA PG/RLS/browser and applicable devices/providers, forward migration/recovery and actual merchant acceptance. No completion percentage until evidence reconciled.
