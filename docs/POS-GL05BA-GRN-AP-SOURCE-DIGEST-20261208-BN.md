# GL-05BA — Independent Original GRN/AP Source Digest Verification

**Date:** 2026-12-08  
**Workstream:** GL-05 (Ozzyl Billing POS)  
**Status:** **LIVE VERIFIED** (SQL291 + COM01-preserving app-only cutover) — read-only Owner Receipt ID inspection, not a journal writer or bank-payment certification.  
**Source baseline:** Main COM01 SQL290 renewal evidence, **276 canonical migrations**. GL05BA uses the next reserved **SQL291**, never reuses/re-writes COM01 SQL290.

## Problem solved

GL05AZ could show equal GRN/AP booked Journal amounts and immutable source audit, but could not independently recompute SQL287's original purchase-source SHA256. A forged, stale or subsequently changed physical/PO/payable source must not be mistaken for a verified original Supplier AP Journal. GL05BA adds independent reconstruction and a precise Owner result, without enabling posting.

- `sql/291_gl_recompute_original_grn_ap_source_digest_readonly.sql`: Owner-bearer-proven `STABLE SECURITY DEFINER` read-only function `g17_recompute_grn_ap_source_digest(shop_uuid,receipt_uuid)`. Rebuilds original SQL287 V1 JSONB SHA-256 from current receipt, order/supplier, payable, all receipt lines, uniquely corresponding physical stock movements and COGS sidecar asset evidence. Bounded **100** receipt lines; ordinary original PCS tracked-stock only, exact pack × cost and receipt/payable totals. Checks event count, timestamps, historical valuation evidence, unknown stock = 0, linked product/receipt/order identities and original supplier. Does **not invoke** the SQL287 writer or INSERT/UPDATE any table.
- Returns `source_verified`, `recomputed_digest`, `stored_digest`, `digest_matches`, `source_amount_minor`, bounded `source_event_count` and explicit reason. Missing Receipt/AP, missing/ambiguous physical evidence, altered inventory configuration, cost mismatch, unknown source, supplier payment/return/refund receivable and source history inconsistencies **fail closed**. An original journal that has not been posted is differentiated from an invalid receipt.
- Grants normal `ozzyl_app` EXECUTE on **this read-only function only**; restricted SQL287 journal-posting function `g17_post_verified_purchase_ap_engine(uuid,uuid)` remains EXECUTE denied, generic journal table DML denied, FORCE RLS maintained.
- `src/retail/gl-grn-ap-journal-readback.ts` queries SQL291 **within the existing authenticated Owner GET transaction** only when a stored original journal exists, using existing scoped `REPEATABLE READ READ ONLY` and timeout, strict proof-shape checking and only a source-specific status upgrade. Valid stored booked/audited journal + recomputed original digest, verified source amount and zero post-original adjustments → `POSTED_GRN_SOURCE_DIGEST_MATCHED`; otherwise `POSTED_GRN_SOURCE_DIGEST_MISMATCH`, `POSTED_GRN_SOURCE_EVIDENCE_UNVERIFIED` or existing settlement/source conflict. **Never** certifies bank payout, journal receipt independent recomputation, supplier payment/return compensation, closing balance, statements or future app posting.
- `web/retail/GLGrnApJournalReadback.tsx` shows current Source Digest Recomputed YES/NO, Source Digest Match YES/NO, explicit missing-source reason where relevant. Mobile responsive, no Post/Pay UI, stale responses discarded on new Receipt ID input.

## Actual engineering QA on isolated PostgreSQL 18

`CI= node --import tsx scripts/gl05ba-grn-ap-source-digest-pg18-qa.mjs`:

- Latest Main + SQL291 canonical **277/277 fresh apply + 277/277 no-op replay PASS**. SQL290 COM01 renewal evidence remains unchanged.
- Exact synthetic ordinary PCS GRN → single physical movement/COGS verified sidecar → original Supplier Payable → immutably posted balanced Inventory Asset Debit and AP Liability Credit gives **identical recomputed SHA256** to SQL287's stored digest and real authenticated Owner GET reports `POSTED_GRN_SOURCE_DIGEST_MATCHED`.
- Other-shop Owner, anonymous and Cashier rejected; normal app role can execute only digest **read** function and cannot execute original **posting** function.
- Changed payable amount, missing AP, no physical movement and recorded supplier payment/return fail closed. Immutable original purchase line rejects direct cost mutation; change to a mutable product's track-stock setting causes `POSTED_GRN_SOURCE_EVIDENCE_UNVERIFIED`, not false digest-match; restoring that setting restores original match.
- Existing SQL287 concurrent first-post exact-once, immutable audit/source mutation, old GL05AU/AV/AX tests still covered. No live merchant journal was created.
- **19/19** combined GL05AU, GL05AW, GL05AZ+BA Node source/safety tests; **34/34** Supplier Chromium mobile 390px/desktop 1280px; **13/13** Owner Chart Chromium; full TypeScript check, API esbuild and complete Web Vite build PASS. All tests are isolated/local—not signed real Owner UAT.

## Release guardrails

This is a **read-only feature**, not an authorization to post GRN/AP journals. An actual Production deployment must compare the **current** Main, live app image, canonical migration count, exact SQL290/SQL291 checksums, unchanged Docker Compose stack/config and existing flags, and recent encrypted PostgreSQL **plus private-media paired restore evidence**. Do not use an old GL05AZ/AX app as image base after COM01 goes live. Build from the exact currently healthy COM01 image and apply SQL291 forward-only before Owner UI/API image cutover. Do not delete SQL290 or roll back production migration history. If backup expires, another agent migrates or Main advances, **stop** and rebase. App-only rollback is possible; SQL291 history is forward-only.

**Still incomplete:** actual supplier disbursement verification, source-locked user-facing financial POST, payment and supplier-return compensating journals, independent journal receipt recomputation, full payable/Inventory Asset and financial statements reconciliation. GL05AW global posting gate remains **NO_GO**.

## 2026-12-08 Production confirmation

SQL291 is live as canonical receipt **277**, original COM01 renewal-evidence SQL290 remains immutable, current app image is `ozzyl-billing:gl05ba-original-grn-source-digest-20261208` **healthy**, unchanged full 81 production Compose overlays and environment. Anonymous Owner readback is HTTP 401; generic app journal writer EXECUTE and Journal INSERT remain denied. Production contains **zero** GL journal rows and **zero** journal audit rows. Independent GL05AW readiness remains **NO_GO** for source-to-posting, supplier bank disbursement, returns/payment compensation and certified finance. Read [Production release evidence](POS-GL05BA-READONLY-PRODUCTION-RELEASE-20261208-BN.md). No merchant original source SHA was independently evidenced in Production because no merchant GRN/AP/journal source records were available; verified positive cases were disposable PG18 QA only.
