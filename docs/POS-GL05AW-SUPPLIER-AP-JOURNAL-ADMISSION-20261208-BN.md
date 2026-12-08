# GL-05AW — Supplier AP Journal Admission / Independent Evidence Gate

**তারিখ:** ৮ ডিসেম্বর ২০২৬  
**Scope:** Ozzyl POS — GL-05AU Purchase Receipt/Physical Valuation/AP source + GL-05AV recorded Supplier Payment/Return source, তারপর ভবিষ্যৎ GL journal integration।  
**Classification:** **SOURCE AUDIT / NO-GO / NO FINANCIAL WRITER**। এই ধাপের কাজ Production account data-তে কোনো journal, supplier payment, bank transaction, receipt, migration বা role mutation করে না।

## Existing source and journal ownership review

Existing canonical model:

1. `sql/032_purchase_goods_receiving.sql`: physically accepted GRN and per-product received lines, not a posted Inventory Asset debit.
2. `sql/033_purchase_supplier_payables.sql`: per-receipt original Supplier Payable and **recorded_only** manual payment evidence, not verified bank disbursement.
3. `sql/035_purchase_supplier_returns.sql`, `039_supplier_paid_return_receivables.sql`: physical supplier returns, AP-offset allocation and refund receivable, not a certified cash refund receipt or GL posting.
4. `sql/055_cogs_evidence_sidecar.sql`: physical stock/source cost evidence, not a financial source-to-journal posting authority.
5. `sql/257_gl_immutable_journal_storage_only.sql`: immutable chart-snapshot, balanced journal, `source_kind/source_id/source_digest`, one source identity per shop, FORCE RLS and no generic `ozzyl_app` SELECT/INSERT.
6. `sql/262,263,264,269,274`: restricted source-specific writers exist for **invoice, recorded invoice payments/refunds and verified sale COGS/reversal**, not for purchase-to-payable or supplier disbursement. `sql/261` is Owner read-only general journal reporting; it does not certify purchase AP linkage.
7. `sql/266_gl_inventory_cogs_mapping_config_only.sql` supported mapping slots do not include an approved `SUPPLIER_AP_PAYABLE` **LIABILITY** slot or source-locked Supplier AP journal writer. A journal using an arbitrary free-text `source_kind` cannot stand in for a validated Supplier AP contract.

The GL-05AU/AV read-only views report their respective evidence with `purchaseInventoryJournalsCovered=false`, `supplierApJournalsCovered=false`, `cashOrBankDisbursementVerified=false`, `canPostJournal=false`. Do not change those flags based solely on matching physical GRN/AP or a journal-looking source name.

## Actual live database observation

The operator ran **only bounded SELECT statements inside `REPEATABLE READ READ ONLY`**, using the existing production DB container; no merchant record contents or PII were fetched. The latest migration receipt filename and SHA-256 were compared with the matching **canonical source SQL285** and the 271-file manifest.

| Evidence | Observed |
|---|---|
| Running POS app | `ozzyl-billing:com02-cp79-commission-audit-20261208`, healthy |
| PostgreSQL migration receipts | **271**; canonical SQL285 file checksum matched |
| `purchase_receipts` | **0** |
| `purchase_payables` | **0** |
| `purchase_supplier_payments` / `purchase_supplier_returns` | **0** / **0** |
| `gl_journal_entries` / journal names matching Supplier/Purchase/Payable | **0** / **0** |
| Matching AP-named posting functions | **0** |
| Existing mapping revisions including proposed Supplier AP slot | **0** |
| Journal and Supplier Payable FORCE RLS | **ON** |
| Generic `ozzyl_app` Journal INSERT / SELECT | **DENIED / DENIED** |

Zero records in Production are **not** evidence that AP is reconciled. It only means no real merchant's AP posting and payout can be verified in this deployment snapshot. Count queries are bounded (100/1000/10000) and never present truncated scans as exact certified totals.

## New implementation

- `scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs`: read-only aggregate-only auditor; source hash/manifest pin, runtime health, FORCE RLS and app journal permission, AP contract/mapping checks; **explicit `NO_GO`** and non-zero exit code **2**. No mutation methods.
- `tests/gl05aw-supplier-ap-journal-gate.test.mjs`: **6/6 PASS** for empty ledger, synthetic apparent journal, missing account contract, unsafe generic grants, broken FORCE RLS, schema/runtime drift, scan overflow and fabricated inputs.
- Existing `scripts/gl05au-canonical-owner-http-pg18-qa.mjs` rerun against unchanged Main code: **full 271/271 PostgreSQL 18 canonical apply/no-op replay + Owner HTTP 401/403/200/Revocation + physical GRN↔AP positive/negative cases PASS**. Separate disposable database removed.
- GL-05AU/AV product code, Product/Stock, Journal, Payment, Subscription, Dealer, OFF-01/G15, CP79 and Web components are **unmodified** in this task. There is no new numbered SQL migration and **no new application image to deploy**.

Read-only operator check:

```sh
node scripts/gl05aw-supplier-ap-journal-gate-readonly.mjs --live-readonly
# Emits status NO_GO and exits 2 by design; a release tool must stop.
```

## Required work before any AP journal release (separate approval)

- **Chart and policy:** explicit Owner-managed `SUPPLIER_AP_PAYABLE` liability account mapping, revision/CAS and immutable audit, period and opening-AP rules, safe missing mapping behavior; no default account silently selected.
- **GRN/AP journal contract:** source identity tied to immutable receipt and payable, exact physical cost evidence and supplier ID, same shop, completed-day/fiscal policy, source digest and independent journal receipt; debit mapped Inventory Asset and credit mapped Supplier AP for eligible goods received, with balanced lines and replay/duplicate control.
- **Payments/returns:** separately recorded payment versus independently verified cash/bank disbursement, return-credit AP offset versus supplier refund receivable/actual refund receipt; compensating journals must never invent bank cash movement. Handle partial returns, late evidence, clock/cutoff, cancellation and correction via separate immutable source identities.
- **Database security:** restricted source-locked execution not available to generic POS app; owner/tenant validation, FORCE RLS, version recheck and isolation, immutable audit and idempotency/concurrency double replay; denial of ordinary DML and forged source.
- **Acceptance:** complete disposable canonical PG18 migration, finance writer-negative tests, empty/late/stale/conflict/overflow/multi-shop/role revocation cases, authenticated Owner API/Chromium desktop/mobile, cold restore and recovery; release only after independent approval and genuine merchant/source verification.

**Hard boundary:** neither matching recorded payment allocation nor receipt-to-stock linkage establishes full GL coverage. No automatic journal creation or Supplier Cash/Bank Paid status is authorized by this gate.
