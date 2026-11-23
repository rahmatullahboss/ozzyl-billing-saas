# Agent C — atomic owner-selected original lot bulk hold (2026-11-23)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Branch:** `task/final-agent-c-g10-finance-20261122`
**Implementation:** `b0e92d2950f62194d0df2e2c173c58129b0990fb`
**Baseline:** A00 `622999a2`, QA-only combined **105/105** candidate SQL; **87/87** registered migrations unchanged.

## Functional outcome
Added `POST /api/shops/:shopId/pharmacy/lots/bulk-hold`: the original authenticated OWNER deliberately selects 1–25 distinct location-proven original batches and one `RECALL`, `QUARANTINE` or `EXPIRE_HOLD` action, with reason, external evidence and exact locations. The request validates owner/subscription, original shop authority, hash-keyed idempotency, and exact source list, sorts physical product and lot locks, calls the **existing original protected `pharmacy_g16_hold_lot`** for each lot in a **single PostgreSQL transaction**, and stores exact action receipts. All-or-none: one bad location, duplicated/foreign lot, non-expired expiry hold, or revoked principal prevents all changes.

The original writer and independent verifier retain stock/location/grant/FEFO constraints. This is a **custody restriction only**: no global/location physical stock movement, financial posting, purchase/sale, provider settlement, or simulated physical segregation. Physical removal to quarantine still requires the separate authorized held-lot relocation. No worker, background scheduler or self-executing expiry claims. Existing shop authority eligibility and pharmacy activation remain OFF by default.

Owner pharmacy UI exposes the currently loaded, eligible original located lots, explicit multi-select up to 25, one confirmation, immutable source/location evidence, and a frozen same-key retry on uncertain/malformed HTTP acknowledgement. Final client receipt validation requires all exact batch/location/action IDs and no claimed financial/physical movement. If the existing inventory view is truncated (250 lots), it continues to warn; bulk selection **is not** claimed to search every historical/expired batch.

No new SQL candidate, numbered migration, role grant, finance ledger, stock ledger or source history rewrite.

## Direct QA evidence
- Fresh disposable PostgreSQL18: existing **105/105** ordered QA-only candidates applied; 87 registered unchanged. No actual schema admission.
- Mounted authenticated native Pharmacy Fastify endpoint **19/19 PASS** including two original lots at distinct locations, exact two original receipt inserts, all-or-none bad source, unknown original batch, duplicate requested batch, **future-dated EXPIRE_HOLD denied**, cashier denied, concurrent same-key replay (201/200), second-key repost refused, original stock balance/movement and posted COGS unaffected. The early test exposed an extra app-level `FOR SHARE` on G16 authority (403); removed the unnecessary lock, leaving the original restricted writer's protected lock unchanged, then reran 19/19 PASS.
- A00 strict **combined105 source/catalog** provenance check PASS, original private G16/Pharmacy verifier and tenant grants unchanged.
- Native Finance period/Refund allocation/Physical pack/Original supplier settlement tests all PASS: Finance original period, packed refund **6/6**, supplier **6/6**, allocation/payout **10/10**. QA script expected old pre-#105 cost body; updated to derive the **exact latest source substitution** from `a00_pharmacy_relocated_supplier_return_UNNUMBERED.sql`, not to accept an arbitrary body.
- Focused regressions **71/71** and new client proof **3/3**. TypeScript and Web/API build PASS (existing Rollup third-party annotation and large bundle warnings).
- Local Chromium mock mobile-width bulk selected/uncertain 503/malformed receipt/same key and immutable response **1/1 PASS**. Existing relocation Chromium mock **1/1 PASS**. The first new browser run used an ambiguous label selector; corrected and rerun.
- Git diff check PASS and implementation branch pushed. Own disposable PostgreSQL container stopped.

## Explicit remaining HOLD
Independent payment reversal (existing review/withdrawal is not money posting), ACTIVE exchange/warranty canonical settlement, pharmacy tracked reservation/handover and customer return, pharmacy authorized inspected release, automated expiry worker/recurring scan (not implemented here), full batch pagination beyond the existing bounded owner worklist, audited net profit and complete release/device certification. A00 owns ordered candidate admission, final main integration and production deployment. No main merge or production money/stock mutation is represented by this Agent C handoff.
