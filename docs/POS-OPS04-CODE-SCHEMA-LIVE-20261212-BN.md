# OPS04 — Pharmacy MRP dormant code/schema Production release (2026-12-12)

**Status: CODE + SCHEMA LIVE VERIFIED. PHARMACY DISPENSING REMAINS NOT ACTIVATED.**

## Pinned release source and environment
- Reviewed GitHub Main source **`26d378108a09baedcbb0b59344ea21cd627d7120`**.
- Successfully built and installed the image **`ozzyl-billing:ops04-pharmacy-prepared-20261212`** on the existing Ozzyl Billing app; preserved previous rollback image `ozzyl-billing:gl05br-owner-ap-readiness-20261211`.
- The prior GL05BR code-only UI divergence was verified byte-identical in Main for `web/retail/GLInventoryAssetParity.tsx`, `web/retail/GLSupplierApReadiness.tsx`, and `browser-tests/gl-fiscal.spec.ts`. No stale UI overwrite.
- Existing PostgreSQL18 container was **not replaced**; unchanged after deployment. Existing application Env values and required G07/G08 system-wide feature flags were verified identical. The release preserved **98 historical Compose layers**, runtime variable-reference overrides only, and Docker security host configuration including read-only root filesystem, cap-drop and volumes.
- Previous independent encrypted DB + private media restore evidence was present. Read-only storage preflight was healthy before cutover.

## Migration and health verification
- Strict production preflight **`OPS04_CODE_ONLY_PREFLIGHT_PASS`**: existing 296 canonical receipts and checksums match source; exactly **three** pending SQLs 311/312/313; global Pharmacy approval false, zero enabled Pharmacy products, batches, and approved operators.
- Guarded `OPS04_CODE_ONLY_APPLY=YES` produced **`OPS04_DORMANT_CODE_SCHEMA_LIVE_VERIFIED`** with 299 installed canonical receipts, zero reference catalog rows, no Pharmacy activation and no rollback.
- Independent postrelease SQL readback: `schema_migrations=299`, `medicine_reference_catalog=0`, `pharmacy_reference_binding_events=0`, `pharmacy_batches=0`, global approval **false**.
- Independently checked current app image revision exactly `26d378108a09baedcbb0b59344ea21cd627d7120`, app **Healthy**, PostgreSQL **Healthy**, `GET /api/ready` **HTTP 200**; anonymous `/api/platform/medicine-prices/history` **HTTP 401**, disabled `/api/shops/:shopId/pharmacy/price-quote` **HTTP 404**.
- The original compiled app posting and PG18 QA performed before release covered 299/299 canonical migration replay, batch MRP HTTP/stock/finance/idempotency 14/14, platform admin price source 10/10, selected pure-source regressions 27/27, mobile Chromium 8/8, TypeScript/build PASS. No real merchant medicines or prices were used in QA.

## What was NOT activated
- `ENABLE_MUS04_PHARMACY` remains unset/not true, `pharmacy_global_authority.approved` remains false, with zero registered/approved medicines and operators.
- SQL311 reference catalog and source approval UI contain **no uploaded real HMS/MedEx/DGDA feed**; no external source was scraped, scheduled, trusted or published.
- The release did not change existing product selling prices, existing invoice line values, original supplier purchase costs, past MRP evidence or financial postings. New printed batch MRP is optional and immutable when entered on a future authorized GRN; historical unknown batch prices remain unknown.
- Pharmacy legal classification, licensed source provenance, independent operator verification, shop-level enablement, physical Android-device acceptance and broader discount/credit/wholesale batch-price workflows require separate evidence and permission. Ordinary retail Global Price Center remains its own already-live feature.

## Reusable guard
Use `scripts/ops04-pharmacy-guarded-live-release.mjs`, along with the pinned Dockerfile and build/Compose preflight. The script is **historically pinned** to the exact source, parent image and 296→299 ledger; it must not be reused for later deployments without re-review. Never repeat `apply` against an already-migrated 299-ledger production environment. This release was code/schema-only; enabling dispensing is not a follow-on default.
