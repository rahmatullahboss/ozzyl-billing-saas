# REST-08 — Immutable Kitchen Recipe Evidence & Canonical Recipe Billing Guard
**2026-12-14 · Owner A00 · Base Main 6817de5b · branch task/rest08-kot-recipe-evidence-20261214**

## What this actually does
- Uses the original SQL330 immutable `restaurant_kitchen_dispatches.snapshot_json` record; no new migration or additional ledger. When the **independent** server switch `OZZYL_RESTAURANT_KOT_RECIPE_EVIDENCE_ENABLED=true`, owner-authorized Kitchen Queue submit calculates a bounded, version-pinned Ingredient Plan **inside the same original PostgreSQL transaction**. KOT and evidence commit together or both roll back.
- Each linked Menu Product is resolved to the existing immutable SQL339 Recipe version. Validate the original recipe SHA, exact base units (PCS/g/ml/mm), component count and ingredient current unit/tracking. Per-item portions and product-level aggregate required quantities use BigInt; no float, no client recipe overrides. Independently log missing/unlinked/unpublished/inactive ingredients and mark plan incomplete rather than asserting false completeness.
- `ingredientEvidence` contains a tamper-evident stable-canonical-JSON SHA256, pinned recipe version/SHA and ingredient names/quantities. On KOT replay, list or detail reads, validate inner SHA before returning it; legacy KOTs without the new field stay supported and never gain guessed historical recipe versions.
- The live UI shows recorded Recipe version, missing ingredients and aggregate demand beside the saved KOT. Explicit disclaimers: **no stock deducted, no location allocation, no COGS or GL expense posted, no physical paper confirmed**. Normal printed KOT remains food instructions, not claimed accounting evidence.
- Recipe publication takes a shop-wide exclusive advisory transaction lock, KOT and canonical Billing use shared shop lock. This serializes first-ever Recipe publication against a checkout and keeps cashiers parallel, with existing per-product locks and the SQL326 merchant active setting gate.
- **Critical fail-closed rule**: the ORIGINAL `POST /api/shops/:shopId/bills` transaction checks ALL effective product lines for any published Restaurant Recipe before any Invoice/Stock/Payment insert, whether the request has Restaurant Ticket linkage or is a direct standard POS sale. If an ingredient recipe exists, throw HTTP409 `RESTAURANT_INGREDIENT_POSTING_NOT_READY`. This prevents bypassing the not-yet-built ingredient stock/COGS writer. A Restaurant menu without published Recipe remains on previous legacy checkout behavior. Never claim this is actual ingredient consumption.

## QA and data boundaries
- Disposable PostgreSQL 18 real migrations and replay: 325/325 from REST07. Synthetic checkout and Kitchen transaction integration: version pinned at KOT, exact aggregate quantities, same-key replay, first/next Recipe revisions, missing/unlinked recipe, JSON tamper detection, forbidden direct-Bill bypass and restaurant-linked-Bill bypass, no extra Invoice/Stock movement. Existing REST05/06/07 finance/tenant/auth/regression remain PASS.
- Browser mock saved Kitchen Queue KOT ingredient evidence visible on mobile, no automatic print or stock. Existing Pharmacy/workspace flow unaffected. TypeScript 0 errors, production Web/API build PASS, Chromium business/Pharmacy/Restaurant regression 7/7 PASS.
- Direct generic POS /bills bypass attempt rejected with HTTP409 alongside the linked Restaurant bill; invoice and stock movement counts unchanged. Shared/exclusive shop-wide advisory lock serializes first Recipe publication with canonical checkout.
- Production remains zero Restaurant opted-in merchants in current known evidence; no demo data inserted, no existing recipes enabled by server flag alone.

## Remaining before true automatic ingredient stock
1. Define actual cooking/portion-consumption event timing (READY, SERVED or canonical Bill) and immutable recipe version binding when kitchens do multiple rounds.
2. Reuse/extend restricted G16 Location stock movement and original WAC/COGS accounting writer (no generic unlinked OUT movement) under the ONE canonical financial transaction.
3. Exact shortages, location/batch FEFO, warehouse transfers, producer waste, partial refund and entire Bill void/reversal, concurrency and multi-tenant conservation.
4. Only then lift the fail-closed Recipe Bill guard. Physical thermal printer/Android APK and merchant UAT still separately open.

**Release status:** Pending guarded image-only deployment; report live only from verified receipt.
