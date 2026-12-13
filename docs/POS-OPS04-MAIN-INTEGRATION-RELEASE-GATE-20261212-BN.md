# OPS04 Pharmacy — Main merge & guarded release boundary (2026-12-12)

**Code merged to Main:** `b262670a857212c32315fe6e40dacde0d4e7b3d1`, non-force fast-forward; prior Main `973ffb981da58a6ffe000eb85b2fcb577ca62589`. Integration commit `b86cea31e0b7804885da4fdd093af64d6f5b808c`.

## Verified source and scope
- Main's numbered migrations 301–310 retained; Pharmacy additions 311/312/313 (global reference price publication, printed original batch MRP, immutable reference mapping/suggestions) are forward-only and preserve SQL body.
- Shared Web+Capacitor React billing supports an opt-in, actual entered-price FEFO quote and draft line split for straightforward whole-piece paid immediate sales; no second invoice/stock/payment writer. Original G16 posting changed same-product ordering to immutable invoice-line order while preserving sorted product locks.
- Unknown-MRP/zero-price/unauthorized cashiers, ambiguous or unsupported cross-feature pricing are rejected for automatic draft split; server revalidates the actual lots before atomic posting. General retail goods use the separate already-live PRC01 Global Price Center, not Pharmacy publication.
- Fresh isolated merged-source acceptance: 299/299 PG18 canonical migrations and replay, actual authenticated original GRN/bill/payment/stock/idempotency 14/14, platform admin price API 10/10, quote/client/Restaurant/GL selected unit 27/27, 360px Chromium 8/8; `npm run typecheck`, `npm run build` PASS. Production data were not touched by this QA.

## Production admission — NOT DEPLOYED
- Read-only checked running app `ozzyl-billing:gl05br-owner-ap-readiness-20261211`, healthy; live image revision `6eba4087a52af5064fb63a4435e68ce0765314c6`; PostgreSQL18 healthy with **296** migration receipts.
- The live runtime does **not** have `ENABLE_MUS04_PHARMACY=true` configured. Consequently a generic Main app swap alone must **not** be represented as enabling pharmacy.
- Latest Main requires **three additional SQL receipts 311–313** over the live 296. A dedicated image (with all inherited labels/95+ overlay configuration), exact pinned schema prefix/checksums, backup freshness, runtime role/feature flag review, storage reserve, non-destructive migration and app health plus rollback/readback are mandatory before any controlled cutover.
- External HMS licensed feed verification, independent pharmacy dispensing/global regulatory approvals, actual medicine identity and physical Android acceptance are separate gates; never infer those from local synthetic samples.
- **Decision: release HOLD, code Main merged.** No production migration, pharmacy activation or app restart carried out in this task. Existing live shop data, invoices and prices unchanged.
