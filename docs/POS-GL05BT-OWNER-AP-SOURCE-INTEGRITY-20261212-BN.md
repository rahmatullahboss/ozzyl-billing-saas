# GL-05BT — Supplier AP Source Integrity Scan (Owner-only, read-only)

**Date:** 2026-12-12. **Scope:** add real shop-scoped recorded Purchase Receipt–Supplier Payable linkage/amount verification to the Owner Accounting readiness screen. No SQL migration, journal write, approval record or bank integration.

## Actual source inspection

Earlier GL05BP reads an existing 20-row linked receipt picker. It cannot detect a Purchase Receipt with no Supplier Payable and cannot say whether a Payable amount matches the receipt total. GL05BT adds a separate **Check Receipt–Payable Integrity** button inside the existing Owner readiness panel.

- New `GET /api/shops/:shopId/accounting/supplier-ap-source-integrity`: authenticates active shop Owner, checks subscription and performs existing transaction-local signed Owner token validation, `REPEATABLE READ READ ONLY`, bounded query timeout and no-store headers.
- Two explicit `shop_id`-scoped read-only queries with forced RLS, one for Purchase Receipt–Payable linkage and amount comparison, one for independently enumerating Payables. Both scan up to 101 rows, permitting a **complete exact cohort only when at most 100**. If more, response is `SOURCE_SCAN_OVERFLOW`, `scanComplete:false` and all detailed counts NULL. Does not claim partial amounts as whole totals.
- Shop has no receipts/payables → `NO_RECORDED_AP_SOURCE`, **not** reconciled.
- Amount mismatch, unlinked receipt/payable → `RECORDED_SOURCE_CONFLICT`.
- All receipts linked with exact `total_minor`/Payable original amounts → `RECORDED_SOURCE_LINKS_MATCH`, **recorded source only**, not GL/Bank certified.
- Strict server projector & client proof prevent duplicated source IDs, malformed amounts and fabricated status/count combinations; JS money uses BigInt.
- No financial posting permissions, bank confirmation or independent mapping approval. Every response `canPostJournal:false`, `financialPostingStatus:'NO_GO'`, `bankSettlementVerified:false`, `mappingApprovalVerified:false`, `journalAuditVerified:false`. This is a diagnostic, not an admission gate.
- Account, merchant, payment details and receipts not returned; only bounded counts.

## Verified QA

- 6/6 focused unit tests: empty source, matched source, missing payable and amount mismatch, unlinked payable, overflow fail-closed, malformed IDs/amounts/duplicates, read-only SQL/shop scope.
- 12/12 390px Fiscal Chromium (including new two-shop no-data-reuse, GET-only, amount-conflict UI regression).
- TypeScript `npm run typecheck`: **PASS**; `npm run build` Web + API: **PASS**.
- Existing GL05AW Production read-only gate remains NO_GO: canonical 299/299 SHA verification PASS; real AP receipt, payable, payment, journal, mapping all 0.
- No writes to Production financial/source tables; no Production activation from a Main merge alone. Check a current signed source/runtime/migration/paired-backup cutover receipt before claiming this new button LIVE.

## Remaining financial prerequisites

Recorded source linkage is not independent accounting approval, source-locked GL journal/Audit reconciliation or external Cash/Bank/Mobile settlement. No journal posting or finance ledger activation until genuine shop transactions, accountant-approved mapped accounts and independently verified settlement evidence are supplied. Do not fake data or use Demo/QA records as Production financial certification.
