# GL-05BP — Owner Supplier AP Go-Live Readiness (read-only)

**Date:** 2026-12-11. **Main integration target:** source-only, no DDL or financial writer.

## What changed

Owner → Accounting → Inventory Asset / Supplier AP ↔ GL section now includes **Supplier AP — Go-Live প্রমাণ ও বাকি কাজ (Read-only)**. The Owner clicks **Review Supplier AP Readiness** to see a combined, shop-local evidence checklist.

It reuses the **existing Owner-only** APIs: `GET /accounting/all-account-mapping` and `GET /accounting/supplier-ap-receipts`. It does not create a new ledger, modify a mapping, write an attestation, call a bank provider or authorize posting.

- Shows current saved mapping slot completeness: Inventory Asset (Asset), Supplier AP Payable (Liability), Cash Recorded Clearing, and—when supported—Refund Receivable, Return Loss and Gain. Server-reported stale account revisions are excluded.
- Shows whether at least one **linked** Purchase Receipt–Payable source exists in the first page. It **does not** claim all purchases or receipts were scanned, nor that unlinked purchase receipts are absent.
- Never equates a saved account mapping with independent accounting approval.
- Does not label recorded payment as bank settlement. Source-linked journal/audit and external bank/mobile/cash payout remain **NOT CERTIFIED / NOT VERIFIED** until independently reviewed.
- Clearly displays **Financial Journal Posting: OFF; GO-LIVE: NO-GO**. No endpoint or UI action can approve financial journal posting.
- Read-only requests use current authenticated same-origin Owner endpoints, AbortController for shop switching, disabled button during requests, and strict response proof (mode, flags, source UUID, nonnegative integer original amount, cursor).
- 390px mobile list has no overflow. A new shop starts without prior shop's data; new request is required.

## Actual validation

- Full Fiscal Chromium regression **11/11 PASS** including new GL05BP read-only, mobile, stale slot, current-source, 2-shop isolation and no-write test.
- Latest GL05BP-focused Chromium after copy correction **1/1 PASS**.
- Vite production Web bundle **PASS**.
- On initial base `63a23977`, TypeScript/full build was blocked by concurrent Restaurant/Pharmacy/GL contract errors. After rebasing on updated Main `76fe71d5`, **full TypeScript check PASS and `npm run build` PASS**, including Vite Web and esbuild API. Focused GL05BP Chromium re-run **1/1 PASS**; full Fiscal Chromium **11/11 PASS** on the updated base.
- No new SQL or PostgreSQL migration. No production API or data writes by this change.

## Release/admission boundary

The running Production app is still the separately verified GL05BN image; **GL05BP is not deployed** by this documentation or Main merge. Do not deploy the full later Main Web/API bundle over schema 286 without coordinated migration compatibility and successful release gates.

Real Supplier Purchase/Payable data, independently approved mappings, finance source-locked posting policy, and real bank/provider attestation remain external business/accounting prerequisites. This checklist improves visibility but cannot substitute for them. A01 Supplier Payment Admission is a separate in-progress workstream and was not changed.
