# Agent 3 — Canonical CASH Correction and Method Reclassification

Date: 2026-11-23. Repository: rahmatullahboss/ozzyl-billing-saas.
Task branch: task/agent3-cash-original-correction-20261123.
Parent: task/agent3-finance-refund-source-parity-20261123 (PR #126, SHA ad310b996127a903eb831867b4a921bba52f050c).
Canonical A00: integration/a00-final-complete-20261122; checkpoint 4bc3a5cfc1c6bab08db1870962e630827858719f.

## Mandatory governance

Source-first audit performed: fetched current main, A00, previous finance and relevant Agent1/2/4 task branches. Read AGENTS.md, Master Completion Tracker, A00 Divergent Branch Reconciliation, engineering, architecture, tenancy and Android reuse runbooks. Existing original financial ledger, restricted source writers, refund writers and cash shift model reused; no second money journal, alternate provider settlement or physical refund created.

A00 alone may integrate, admit a numbered migration, set flags, deploy and certify V1. This branch makes NO live installation change. The older A00 worktree's unrelated dirty purchase-routes.ts is untouched.

## New original source implementation

- New schema proposal sql/candidates/agent3_original_cash_payment_reclassification_UNNUMBERED.sql is QA-ONLY 111th successor after existing 110 QA candidates. It is NOT registered and NOT production admitted.
- Original source correction still uses invoice_payments: immutable source, signed negative source-compensation, original source/payment/review foreign keys, paired positive original method replacement only when needed.
- New original cash_drawer_events kind CASH_RECORD_CORRECTION is a recorded CASH receipt de-attribution, NOT a CASH_PAID_OUT or CASH_REFUND. For MANUAL_BANK/MOBILE -> CASH, append genuine positive CASH_COLLECTION tied to the positive original replacement payment.
- Exactly one original drawer counterpart required per corrected cash-side journal leg by deferred COMMIT trigger; current owner session, original active branch, original cash source and source cashier, original open shift and timestamp, verified original refund allocations/paid/credit/due, owner cash count after correction all checked in same transaction.
- Source cash in a CLOSED shift, cash from another branch/cashier, incorrect counted cash, other tenant, revoked session and duplicate review fail closed. Cash cannot be reclassified by pretending a bank/provider transfer occurred.
- Restricted NOLOGIN ozzyl_g16_correction_writer receives the minimal original source grants. PostgreSQL SELECT FOR UPDATE on original cash_shifts requires UPDATE(status), but existing ACTIVE original shift guard still blocks any actual shift rewrite by the correction role.
- Existing cash_drawer_verify_source, g16_close_original_cash_shift, g16_adjust_original_cash_drawer, confirm_physical_cash_refund and g16_confirm_original_supplier_cash are extended in the successor with the original logic otherwise unchanged, to calculate actual original drawer balance including negative recording corrections. No original 038/migrations edited.
- Existing Fastify order routes add an owner-authorized, idempotent POST .../payment-correction-review/:reviewId/post-cash. It binds snapshotDigest, cashShiftId, observedCashMinor and confirmedCashReconciliation=true. Existing PaymentCorrectionReview React UI shared on web/Android gets open-shift dropdown, observed counted cash and explicit owner confirmation, with retry retaining identical request identity.

## Actual executed test evidence

Disposable postgresql:18-alpine on loopback 127.0.0.1:55693, database g16qa. Fresh installation validated again AFTER final SQL edits, never production:
- A00 combined baseline: 87/87 unchanged registered migrations + 110/110 original unnumbered QA candidates PASS. The new 111th candidate applied separately from exact final file with psql ON_ERROR_STOP=1; ledger remains 87 unchanged.
- AGENT3_CASH_CORRECTION_DISPOSABLE_QA=YES G16_QA_PORT=55693 node --import tsx scripts/agent3-original-cash-correction-pg18-qa.ts — PASS. Original CASH wrong amount 200 -> 125; CASH -> MANUAL_MOBILE and MANUAL_BANK -> CASH; original journal source immutable; receipt/drawer/period/lifetime channel match; zero cash_refund_payouts and no provider transfer. Tests owner/open shift/actual cash count, cashier + cross-tenant denial, forged app-role source denial, duplicate/replay, concurrent different-key exactly-one, rollback, closed shift and final counted close.
- AGENT_C_CORRECTION_DISPOSABLE_QA=YES AGENT_C_CORRECTION_PREINSTALLED_QA=YES G16_QA_PORT=55693 node --import tsx scripts/agent-c-g16-payment-correction-pg18-qa.ts — PASS all earlier MANUAL_BANK/MANUAL_MOBILE amount correction and reverse method reclassification, original refund cap, negative cross-date report, duplicate/replay/concurrency, rollback, immutable original payment, customer due. One OLD test expectation was updated: CASH target preview now valid, but posting still requires separate OPEN-shift cash evidence.
- Chrome Playwright browser-tests/g16-payment-correction.config.ts — 3/3 PASS: old review, old withdrawal, new CASH owner/count/shift gate and same-key retry.
- Finance + shift source unit test group — 22/22 PASS.
- Nine targeted exchange classification, supplier return and verified cost/margin unit files — 65/65 PASS.
- cash-shift-api.test.ts + cash-refund-payout-api.test.ts + cash-refund-payout-contract.test.ts — 4 PASS, 2 SKIP, since legacy dedicated 55492 PostgreSQL/executor integration fixture was not available. DO NOT claim these two passed.
- npm run typecheck PASS; npm run build PASS for Web and API; existing Rollup warnings only.

## Source-first requirements matrix: exact work left

| Original requirement | Classification at this branch | True remaining acceptance |
| --- | --- | --- |
| Manual BANK/MOBILE wrong amount | IMPLEMENTED_BUT_QA_PENDING | Original PG18 PASS, independent A00 final-SHA signoff |
| Wrong CASH recorded amount | IMPLEMENTED_BUT_QA_PENDING | New restricted PG18 PASS, unadmitted candidate and real owner physical reconciliation |
| CASH <-> manual method correction | IMPLEMENTED_BUT_QA_PENDING | New restricted PG18 PASS all three cases, no provider transaction claimed |
| Original compensation/idempotency/source | IMPLEMENTED_BUT_QA_PENDING | PG18 signed source, immutable original, concurrency and rollback PASS; A00 signoff |
| Cash shift & branch Finance parity | IMPLEMENTED_BUT_QA_PENDING | Exact original shift/branch/period PASS for correction; witnessed real shift acceptance |
| Customer due/refund chain | PARTIALLY_IMPLEMENTED | Corrected payment chain PASS; ACTIVE exchange + real stock return integration OPEN |
| ACTIVE G10 exchange actual settlement | GENUINELY_MISSING | Legacy G10 original writer deliberately rejects ACTIVE G16 source. Agent 2 owns ACTIVE original serial/warranty/exchange legs |
| G10 upgrade collection & downgrade physical payout | PARTIALLY_IMPLEMENTED / GENUINELY_MISSING | Existing legacy restricted flows cannot claim ACTIVE physical stock + real cash refund. Agent2 and original 038 restricted payout integration required |
| Internal exchange credit | PARTIALLY_IMPLEMENTED | Existing original noncash classification and 079 allocation, full ACTIVE settlement not certified |
| Full/partial customer returns | IMPLEMENTED_BUT_QA_PENDING | Original refund/return writers exist, final crossbranch actual stock/COGS proof OPEN |
| Supplier original AP / settlement | IMPLEMENTED_BUT_QA_PENDING | Original supplier cash/manual and return source exists, unit tests PASS; dedicated real PG18 mixed merchant proof OPEN |
| Supplier return/refund/offset | IMPLEMENTED_BUT_QA_PENDING | Source exists, 65 supplier/margin/exchange tests PASS; Agent1 original WAC and A00 acceptance pending |
| Branch revenue/AP/collections | PARTIALLY_IMPLEMENTED | CASH+manual correction source parity PASS, full crossbranch supplier/exchange remains |
| Physical WAC/COGS / return reversals | PARTIALLY_IMPLEMENTED | Existing exact-source finance readers; Agent1 physical witnessed count, original receipt and custody proof required |
| Audited net P/L | PARTIALLY_IMPLEMENTED | Existing auditedNetProfit=false is correct until all actual original COGS/expenses/statutory basis verified; never invent net profit |
| Historical event dates / source parity | IMPLEMENTED_BUT_QA_PENDING | Previous Agent3 refund cutoff PG18 correction PASS; supplier time basis still needs final source acceptance |
| Full independent V1 Finance certification | IMPLEMENTED_BUT_QA_PENDING for scoped CASH; V1 NO-GO | A00 final SHA, Agent1+2 ACTIVE original stock and exchange, merchant cash count and all remaining finance evidence |

## A00 action

Fetch this branch, parent PR #126, latest main and A00. Review existing original trigger and role grants; rerun fresh 87+110+111 disposable schema, original CASH and original Manual PostgreSQL acceptance, 3 Chrome tests, unit, typecheck and build on exact integrated SHA. Register no SQL automatically; migration candidate requires explicit A00 independent security/data/governance approval and safe installation rollout. Coordinate with Agent2 ACTIVE G10 and Agent1 WAC/physical stock: do not duplicate their writers. Keep V1 HOLD until all active features and real end-to-end acceptance are completed.

## Additional fresh integrated PG18 acceptance after task branch PR creation

The same disposable PostgreSQL18 database contains the fully exact original 87+110+111 candidate schema. Each scenario created distinct tenant-specific fixture records; no live sources modified.

- agent-c-g16-supplier-cash-http-qa.ts with A00_COMBINED_DISPOSABLE_QA=YES, A00_FINAL_COMBINED_QA=YES, AGENT_C_SUPPLIER_NONCASH_QA=YES, AGENT_C_SUPPLIER_RETURN_WAC_QA=YES, AGENT_C_REFUND_COST_PREINSTALLED=YES — 6/6 PASS: supplier original cash payment and refund receipt, noncash branch, cross-branch AP/receipt source, concurrent shift close, forged writer denial and physical supplier WAC versus GRN value separated. Merchant opening carrying cost without proof remains UNKNOWN.
- a00-g16-supplier-return-http-qa.ts with A00_FINAL_COMBINED_QA=YES — PASS source-linked original supplier return, AP offset, refund receivable, over-return rollback and inventory conservation; no broad stock grant.
- agent-c-g16-finance-period-http-qa.ts with A00_FINAL_COMBINED_QA=YES — PASS original branch and historical event-date attribution, signed return/source income, original COGS and gross margin, original payments, due, product WAC, two branches, backdated time proof, cursor paging, rate limits, owner/cashier/foreign denial.
- agent-c-g16-refund-allocation-http-qa.ts with AGENT_C_REQUIRED_ALLOCATION_QA=YES and AGENT_C_PAYOUT_GUARD_QA=YES — 10/10 PASS original partial/terminal refund source allocation, exact unique source caps, physical CASH payout with separate dedicated original executor, OPEN shift/membership and original refund branch difference, shift handover and close, replay, rollback and forged source.
- Historical agent-c-g16-partial-return-http-qa.ts originally attempted CASH/Bank partial refunds without explicit source allocations; latest original mandatory allocation correctly rejected it. Fixed the outdated **fixture only**, adding exact original payment IDs + amounts for each 100/200 refund from already-observed original payments. Existing original business writer unchanged. With strict final schema the fixture now returns 4/4 PASS, including source and WAC conservation and physical refund shift handover.
- Historical refund source parity real PG18 separate suite — PASS malformed source unknown, later allocation does not rewrite opening cutoff, exact current verified after recorded correction.

The original legacy separate 55492 cash API integration tests remain 2 SKIP, not a failure and not claimed as green. New strict real PG18 refund allocation suite provides overlapping actual original physical payout/shift evidence instead.

**Important:** These are TESTS of current synthetic disposable source writers, not evidence of actual merchant's witnessed opening WAC, ACTIVE G10 serial replacement, or final audited net profit. Keep those rows OPEN and V1 HOLD until A00/Agent1/Agent2 and external evidence complete.

## Legacy G10 actual transaction acceptance (not ACTIVE G16)

After CASH and original supplier acceptance, ran the canonical existing source test:
NODE_OPTIONS was not used; exact invocation: node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only e6ac73898f367263e65fd19220c8ea78504cd634.

Result: AGENT06_G10_079_COMPLETE PASS. This independently created and destroyed a separate disposable PostgreSQL 18 container, applied 87 installed original migrations and the historical unregistered 079/102/103 candidate sources only within that fixture. Verified actual original returnPartialTrackedOrder, stock restoration, replacement invoice, noncash EXCHANGE_CREDIT, manual mobile upgrade collection, original signed financial and customer/CSV reports (59 HTTP report matrix fields, plus 22 original report-service comparisons), authenticated 390x844 Chromium HTTP, exact replay/concurrency, wrong-tenant/cashier denial, negative rollback, actual CASH downgrade physical payout in legacy G10, restricted source roles, serial/warranty receipt and cost source unknown fail-closed.

This proves the legacy original G10 financial writer is present and should NOT be rebuilt or blindly remerged. It does NOT certify ACTIVE G16 exchange, since original exchange-g16-authority denies ACTIVE source and serial/location/custody transactions require Agent 1/2 joint original writer. Maintain the OPEN ACTIVE exchange G16 line and separate owner merchant physical acceptance. First plain node invocation without the tsx loader correctly failed with ERR_MODULE_NOT_FOUND before any merchant data was used; passing with tsx loader provided real successful PG18 evidence.

## Final handoff branch sequencing and review

Draft PR #126 (Agent 3 refund historical source read guard) targets canonical A00. Draft PR #127 (this CASH correction) is intentionally STACKED on #126; GitHub current PR mergeability clean. Source-first rule: A00 must review and integrate PR #126 first or incorporate its exact source once, then review only PR #127 delta. No parallel duplicate cherry-picking. New 111th schema still NOT_ADMITTED, production activation and main merge blocked.
