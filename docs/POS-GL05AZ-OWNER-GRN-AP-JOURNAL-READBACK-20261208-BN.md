# GL-05AZ — Owner GRN/AP Journal Readback (Read-only)

**Date:** 2026-12-08  
**Phase:** **LIVE VERIFIED — READ-ONLY OWNER INSPECTION / FINANCIAL POSTING OFF**  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**QA workspace:** `/data/pos/pos-gl05az-readback-qa-20261208`.

## Purpose and strict financial boundary

GL05AX created the optional `SUPPLIER_AP_PAYABLE` Liability mapping. GL05AY SQL287 installed the **migration-owner-only** restricted original GRN/AP journal engine into Production, but normal `ozzyl_app` has **no EXECUTE** and **no direct journal DML**, no Owner web POST, and 0 Production merchant journals. GL05AZ supplies the necessary independently accessible **Owner-only read-only** individual Receipt→Supplier AP→stored Journal/Audit inspection; it does **NOT** authorize or invoke the journal engine, import opening balances, settle a supplier or certify third-party banking.

- Forward-only SQL **288** `g17_grn_ap_journal_readback(shop_uuid,receipt_uuid)`: one-row tenant-scoped original Purchase Receipt, exact Purchase Payable, recorded payment/return counts, original `PURCHASE_GRN_AP_VERIFIED` stored journal and immutable source-audit identity/digest match. `STABLE SECURITY DEFINER` with the existing cryptographic `g17_chart_owner_authorized` proof. Only the **read function** grants EXECUTE to `ozzyl_app`. Original journal table remains FORCE RLS and generic app INSERT/SELECT denied; GL05AY writer function remains denied. No new data tables, financial mutations or journal triggers.
- `src/retail/gl-grn-ap-journal-readback.ts`: strict projected row validation, original Receipt/payable amounts, booked Journal two independent Account snapshots with the expected debit/credit identity, source audit count/digest, source mismatch and subsequent payment/return notices. Seven distinct statuses and defensive rejection of malformed/forged source proof. **No source SHA256 replay, no journal receipt independent recomputation and no bank payout verification**; all flags always false for financial certification and posting.
- `GET /api/shops/:shopId/accounting/grn-ap-journal/:receiptId`: normal Owner cookie, active subscription, shop membership and tenant proof twice; 10/min rate cap, `REPEATABLE READ READ ONLY`, bounded 7-second SQL timeout, `Cache-Control: private, no-store`, `nosniff`; no POST.
- `web/retail/GLGrnApJournalReadback.tsx` displays a compact Owner-only Purchase Receipt UUID field under the existing Inventory Asset report, with individual journal/audit result, no stale-data reuse on edits, no `Post` or `Pay Supplier` action. Existing GL05AU and GL05AV reports retained; 390px and 1280px responsive tests.
- Main chart/settlement code and the existing SQL287 restricted engine are **unchanged**. New manifest entry **288** appended after SQL287.

## Real verification evidence — isolated PostgreSQL 18

- `CI= node --import tsx scripts/gl05az-owner-grn-ap-readback-pg18-qa.mjs`: disposable PG18, canonical **274/274** migrations fresh apply and no-op replay PASS, authenticated Owner GET before and after synthetic verified original GRN/AP posting; anonymous 401, Cashier 403, cross-shop Owner 403, missing Receipt, missing AP, amount/audit mismatch, recorded payments, closed period, stale account, retry and concurrent original posting. Positive GRN/AP synthetic ৳1000 debit and credit is only on destroyed QA database; no Production journal writer call.
- Source / safety / new projection Node tests: **15/15 PASS** (old GL05AU + GL05AW and new GL05AZ).
- Chromium Supplier/Inventory UI 390/1280px **28/28 PASS**, including new readback, forged `canPostJournal`, missing AP and legacy 22 tests. Chart/GL05AX Chromium **13/13 PASS**.
- Full monorepo TypeScript `tsc --noEmit` **PASS**, API esbuild **PASS**, complete Web production Vite build with G07/G08 ON **PASS**.

## Release/admission rules

Any Production release must be **schema SQL288 first, app-only image second**, with zero financial writes, exact current 273 ledger/source checksum, owner-approved latest Main and unchanged full Compose overlays/CP79/G12/G15/G07/G08 flags. Verify today’s offsite encrypted PostgreSQL/private-media paired restore marker and preflight before migration. SQL288 changes **only a read function**; image overlay must inherit the exact healthy current GL05AX app. Prior app image is the scoped rollback; SQL migration remains forward-only even on app rollback. Do not deploy if competing migration or current Main changes.

GL05AZ is an admission **readback**, not an Owner posting command. A genuine Owner-only POST with source-locked journal authorization and compensating supplier returns/payments would require separate protocol/permissions and signed real merchant acceptance. GL05AW AP journal/bank release gate stays **NO_GO** until all those future conditions are verified.

## Actual 2026-12-08 Production verification

SQL288 installed as canonical migration **274**, SHA256 verified, new Owner-only readback function can be called by the app role only with a valid Owner bearer/shop scope; restricted SQL287 writer EXECUTE remains denied. Owner UI/API image `ozzyl-billing:gl05az-owner-ap-journal-readback-20261208` is **healthy**, existing CP79/G07/G08/G12/G15 preserved, anonymous audit endpoint HTTP 401. Independent live DB: **0** journal rows, **0** journal-source audit rows. GL05AW version-aware audit is **NO_GO**, because no independently verified real merchant AP journal/bank settlement/return reconciliation exists. [Production release receipt](POS-GL05AZ-OWNER-READBACK-PRODUCTION-RELEASE-20261208-BN.md). A real Owner authenticated UAT remains pending.
