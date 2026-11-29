# A00 — Original GRN acquisition vs imported PURCHASE asset-delta parity

**Date:** 2026-11-29. **Repository:** `rahmatullahboss/ozzyl-billing-saas`. **Base source/remote Main:** `b473dd8adf9e4a68dab9c715ba431ba2e7da8cc1`.

## Original authenticated fail-first

Actual original Fastify + PostgreSQL 18 received three immutable PO/GRN purchases, sold one Pharmacy lot, and posted a real supplier-return AP/credit/cash/physical WAC workflow inside a disposable local database. One test-only `SAVEPOINT` changed a PURCHASE `cogs_stock_events.asset_after` by **+1**, preserving genuine PO/GRN line, receipt price, signed PURCHASE movement, original recognized SALE and Finance records. This is historical import corruption simulation only; original immutability trigger disabled and restored inside the rolled-back QA transaction.

Actual failure:
`A00_G16_232_PHARMACY_COST_FAIL: Imported original PURCHASE asset increase must match GRN acquisition cost, not WAC` — product `hasSource=true` despite sidecar's false asset increase. Original historical valuation already returned UNKNOWN, exposing cross-report disagreement.

A naive initial source correction in the four Finance readers used absent `pr` SQL alias. Authentic original Supplier HTTP demonstrated a genuine 500 from `g16DisposalFinanceTx`: SQLSTATE **42P01 / missing FROM-clause entry for table pr**. Corrected scope-specific aliases `l` for Supplier, `r` for Disposal, Transit Loss and Operating Result, then reran the same original requests to PASS. No unsafe fallbacks or suppressed exceptions were introduced.

## Strict original invariant

Every source-verified PURCHASE COGS sidecar now requires its asset increment to equal the **original immutable GRN acquisition total**:

```sql
purchase_event.asset_after - purchase_event.asset_before
    = purchase_receipt_lines.received_cost_minor
```

This deliberately **does not** require original GRN acquisition to equal mutable or posted pooled WAC; original authentic lot acquisition **500 minor** versus separately posted WAC **543 minor** remains valid and separately labeled. Invalid sidecar asset increment must not yield verified Supplier/Disposal/Transit/Operating Result, historical COGS, physical SALE, RI06 gross margin, immediate refund cost, Pharmacy lot original acquisition or inventory coverage.

Implemented read-only checks in the existing:
- `src/retail/original-cogs-source-proof.ts`
- `src/retail/cogs-physical-evidence-audit.ts`
- `src/retail/cogs-historical-valuation.ts` (historical PURCHASE already validates `assetAfter=assetBefore+originalReceiptCost`; SALE/RETURN source lookup now also confirms original PURCHASE chain)
- `src/branch/g16-supplier-return-finance.ts`, `g16-disposal-finance.ts`, `g16-transit-loss-finance.ts`, `g16-recorded-operating-result.ts`.
- `scripts/a2-historical-grn-cost-admission-preflight.mjs` flags imported PURCHASE sidecar asset delta disagreement and has **18** deliberately corrupted synthetic GRN cases instead of 17.

No source migration, historical manifest/checksum, original payment, GL, WAC, supplier credit, stock writer or actual data mutation.

## Local original verification and limits

- Original authenticated Pharmacy exact review-only **232 PG18**, **8/8 PASS** after correction with deliberately corrupted asset delta staged/rolled back and 17/10 related original financial/stock/COGS/audit deterministic hashes unchanged. Marker `A00_IMPORTED_PURCHASE_ASSET_DELTA_ORIGINAL_GRN_PARITY_PASS`. Original 500 vs 543 distinction preserved.
- Original authenticated Supplier Finance **5/5 PASS**, original AP/cash/credit unchanged and **19-table deterministic before/after hash parity**. Marker `A00_ORIGINAL_SUPPLIER_IMPORTED_PURCHASE_ASSET_DELTA_UNKNOWN_PASS`.
- Original Finance Disposal/Transit/Operating Result authenticated 232 PG18 PASS, including exact original cash/refunds/physical WAC/tenant boundaries; this is not an independent imported-history merchant certification.
- `NODE_ENV=test AGENT6_V1_DISPOSABLE_PG18=YES node scripts/a2-independent-sql-232-pg18-qa.mjs` PASS: effective seven-function catalog, role ACL/definer, RLS and direct SQL cross-shop negatives, original 87→231→forced-failure rollback→232→replay, checksum-tamper denial, imported GRN detector **18** anomalies, disposable cleanup. Synthetic detectors are not actual imported customer history.
- RI06/COGS/historical unit suite **96/96 PASS**, `npm run typecheck` PASS.
- Do not confuse A00's separate clean checkout with independent A2 semantic PASS; full seven-SQL and 12-area A6 evidence still incomplete.

**Production contract:** Existing healthy Docker candidate `candidate-31d8e757`, database 72 installed migrations, unchanged original ledger, NO live SQL migration or Compose update. Exact source authoring can be integrated Main after guarded reviewed local QA, but Production remains BLOCKED until genuine independent A2/A6 GO, applicable qualified encrypted DB/private-media actual restore, Android and merchant hardware witness.
