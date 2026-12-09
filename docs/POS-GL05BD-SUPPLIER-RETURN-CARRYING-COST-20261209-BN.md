# GL-05BD — Supplier Return Carrying Cost vs Supplier Credit

**2026-12-09 · LIVE VERIFIED · READ ONLY · POSTING OFF**

## Why this matters

GL05BC verifies recorded supplier payment, physical-return stock movement, AP allocation, refund receivable and recorded-only refund receipt, but it cannot equate **supplier credit** with the **actual carrying cost removed from inventory**. A genuine stock return can have a supplier credit other than its pooled weighted-average inventory cost. The difference is not automatically profit, supplier bank receipt, a compensating journal or settlement certification.

## New change

- SQL295 `g17_grn_ap_supplier_return_cost_readback(shop_uuid,receipt_uuid)` — Owner-bearer authorized, `STABLE SECURITY DEFINER`, bounded **100 original supplier returns**, read-only (GRN receipt scoped, not collection-wide). Checks exact purchase pack/cost provenance, one immutable matched stock counter-movement, exact COGS event physical before/after and known asset delta, nonnull cost and no unknown valuation. Each event's original `VERIFIED_RECEIPT` or `APPROVED_OPENING` source must resolve to original immutable purchase/opening identity and source version. Records with missing or unproven COGS, missing provenance, wrong source, invalid cost or over-limit fail closed and display **no partial monetary totals**.
- Shows **return credit**, separately **verified carrying cost**, and a signed **carrying cost minus credit** variance. A variance flags accounting policy/review; it never authorizes posting. If no returns, displays zero with `NO_RECORDED_RETURNS`; if return exists but actual cost is unverified, shows `SOURCE_UNVERIFIED` and all cost/credit monetary fields NULL. All return/credit amounts cross-check with GL05BC original adjustment source in the same `REPEATABLE READ READ ONLY` Owner GET transaction. No new route/POST, approval, Cash/Bank writer or app journal DML.
- Existing Owner `Purchase Receipt → AP Journal Audit` UI explicitly separates the return cost status from GL05BC's Supplier Adjustment recorded-only numbers and earlier original GRN source/journal SHA256 checks, with “supplier credit is not inventory cost”, “difference is not profit”, “compensating GL journal verified: NO” and Posting OFF.

## Real engineering acceptance

- Disposable PostgreSQL **18** full canonical **281/281** migrate/fresh + 281 no-op checksum replay PASS. Includes COM01 SQL293 and previous GL05BC SQL294 unchanged.
- Tested current genuine restricted Owner/Cashier/cross-tenant bearer proof: Owner-only read EXECUTE to normal `ozzyl_app`, original SQL287 journal-posting engine still restricted, no generic journal writing.
- Original fully costed tracked PCS GRN produces purchase COGS asset. A **synthetic direct DB supplier return** (not the canonical original G16 supplier return posting function) creates an immutable SUPPLIER_RETURN stock movement but its COGS event has `cost_minor=NULL`, `unknown_reason=MISSING_COST_EVIDENCE`, `source_evidence=[]`. GL05BD correctly returns `RETURN_CARRYING_COST_UNVERIFIED`, zero verified returns, NULL carrying cost, NULL credit and NULL variance. **This negative fixture must NOT be described as an authentic completed carrying-cost positive test**, and the source is not silently inferred from the original purchase price.
- Positive/negative *projection* tests verify that credible separate cost 1000 minor and credit 950 minor produce signed +50 minor difference, not profit or settlement. Tampered cost, fake count, false refund verification and mocked API evidence are rejected.
- Combined Node source/safety **26/26 PASS**, Supplier Chromium at 390px and 1280px **50/50 PASS**, Chart Chromium **13/13 PASS**; TypeScript, full API and G07/G08-enabled Web production build PASS.
- No GL05BD source-specific Production merchant record has yet been tested. Real positive Owner source return requires a signed canonical G16 supplier return with original WAC and immutable provenance; **do not certify it based on the synthetic direct-insert fixture**.

## Production release requirements

Use exact Main lineage and current healthy Production app image; safe isolated PG18 code does not by itself authorize live migration. SQL295 is **forward-only**. Prior baseline SQL294 live had **280** canonical migrations; before future live migration, check other agents' new Main, live schema and app image. Require genuine **encrypted PostgreSQL + private-media paired offsite backup with independent restore proof less than 12h old**, exact SQL295 image SHA/source SHA match, unchanged COM01/CP79/G07/G08/G12/G15 and existing Compose overlay/environment, schema-only **280→281**, source/finance row counts unchanged, no journal or bank writer execution, then image-only app deployment with parent image rollback. GL05AW supplier AP financial posting readiness must remain **NO_GO** pending real bank/settlement source proofs, approved mapping, expense/return compensating journal contracts and signed merchant UAT.

## Actual live status

Canonical SQL295 **281** deployed as Owner-only read-function; image `ozzyl-billing:gl05bd-supplier-return-carrying-cost-20261209` **healthy**. Owner GET unauthenticated HTTP401, `/api/ready` HTTP200; normal app source read EXECUTE true, original restricted GRN/AP journal writer and generic journal INSERT both denied. Real merchant Journal+Audit row counts **0+0**; genuine merchant cost-positive UAT not possible from absent live source. Independent GL05AW **NO_GO**; neither bank settlement nor compensating GL is certified. [Production release receipt](POS-GL05BD-READONLY-PRODUCTION-RELEASE-20261209-BN.md).
