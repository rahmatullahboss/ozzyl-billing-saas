# GL-05BK — Owner Supplier AP Mapping Readiness and Full Fiscal QA Repair: Live Release

**Date:** 2026-12-10, Asia/Dhaka. **Scope:** app-only UX and local QA fixtures; **Financial Journal Posting NO_GO**.

## Independently verified engineering state

- Main source commit at deployment: `c7be27992451cabac109cae2928d1acef8017bee`.
- The old GL05P/GL05Q Browser QA mocks were missing newly mandatory purchase/AP and refund/return source-evidence fields. Updated **test fixtures** to the strict current contract, not the production source-evidence validators. GL05Q text expectation updated to the current `COGS Reversal Journal Receipt Matched: NO`.
- GL Fiscal Chromium **9/9 PASS**; GL Chart Chromium **14/14 PASS**. Mobile 390px, cross-shop scope, and no posting behaviour checked. New persistent Owner mapping readiness panel now counts currently active, correct-kind, matching-revision **saved account mappings only**: base Inventory Asset / Supplier AP Liability / Recorded Cash Clearing, plus Refund Claim Asset / Return Loss Expense / Return Gain Revenue when DB capability is available. Unsaved drafts never count. 0/6 and 3/6 tests PASS.
- Full TypeScript, Web/Vite and API/esbuild production build **PASS**. Git diff check PASS. No GitHub CI/Actions.

## Guarded Production app-only release receipt

1. Parent image `ozzyl-billing:gl05bj-supplier-ap-reconcile-20261210` Healthy; image built from exact source SHA `c7be27992451cabac109cae2928d1acef8017bee` and tagged `ozzyl-billing:gl05bk-owner-mapping-readiness-20261210`.
2. Preflight **PASS**: current SQL300 canonical checksum and **286** migration receipts, exact app-only Compose diff, 91 existing Compose overlays, immutable PostgreSQL FORCE RLS, runtime app journal DML/financial-posting functions denied, paired encrypted DB and private media restore marker valid and 11.02h old. No preflight mutation.
3. Actual app image cutover **PASS**: target image Healthy, `/api/ready` HTTP 200, **91 existing Compose overlays and application environment unchanged**, PostgreSQL container unchanged, source/stock/payable/journal/audit/mapping row counts unchanged. Owner mapping and AP reconciliation endpoints reject anonymous users HTTP 401. Dealer public applications OFF. No financial posting calls. No rollback needed.
4. After release, live bounded read-only GL05AW gate **NO_GO (exit 2 expected)**: schema 286; receipts 0, payables 0, supplier payments 0, returns 0, journals 0, AP mapping revisions 0; 11 AP-named functions installed; `canPostJournal=false`, `apBankDisbursementVerified=false`, `liveProductionWrites=0`.
5. Production image inspect reconfirmed `ozzyl-billing:gl05bk-owner-mapping-readiness-20261210 healthy` with the deployed source label. A separately authenticated Owner browsing session **was not executed against live merchant data**; UI tested locally via strict browser mocks and read-only API permissions exercised in live deployment.

## Remaining independent finance admission

**This release closes the two QA regressions and provides Owner-account-configuration guidance.** It does **not** create chart accounts, configure a merchant mapping automatically, fabricate supplier receipts/payments or verify manual bank transfers.

Full GL05 financial posting must remain **NO_GO** until there is actual merchant Purchase/Payable data, Owner-approved account mapping and gain/loss classification, independently verified bank/payment evidence, completed source-to-journal reconciliation, explicit Owner business acceptance, and a reviewed controlled posting workflow. An empty Production aggregate is not proof of successful reconciliation. Safe to use the deployed configuration/read-only UI; unsafe to assert external finance posting completion.
