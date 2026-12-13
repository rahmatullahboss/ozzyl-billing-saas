# OPS04 — Pharmacy Activation Readiness Web LIVE (2026-12-12)

**Status: LIVE VERIFIED — READ-ONLY OWNER DIAGNOSTICS. NOT PHARMACY DISPENSING APPROVAL.**

## Exact source and release
- Merged Main commit **`4a3c3053f512f583b388e9af3e80321497e361d2`**. The source contains only the Owner Pharmacy Readiness diagnostics, tests, documentation and guarded release packaging on top of the earlier Pharmacy SQL311–313 live schema. Main ahead of deployed image after later documentation-only updates must not be confused with the exact running source.
- Built new Docker image **`ozzyl-billing:ops04-pharmacy-readiness-20261212`**, compiled from exact Main, based on prior healthy **`ozzyl-billing:ops04-pharmacy-prepared-20261212`** image (rollback preserved). Replaced compiled Web/API only; **no database migrations or data imports** in this update.
- Guarded script `scripts/ops04-pharmacy-readiness-live-app.mjs`: `build` → `OPS04_READINESS_IMAGE_BUILT`; `preflight` → `OPS04_READINESS_PREFLIGHT_PASS`; explicit `OPS04_READINESS_APP_APPLY=YES` → `OPS04_READINESS_APP_LIVE_VERIFIED`. Source image labels, prior runtime environment, 99 Compose overlays, existing G07/G08 flags, HostConfig security and PostgreSQL Compose hash were verified. Rollback unnecessary.
- Preflight checked all 299 installed SQL migration filenames and checksums against reviewed Main and fresh paired encrypted DB+media restore evidence; storage gate healthy. The real production PostgreSQL container was unchanged, not re-created.
- Independent postdeployment readback: running image label source SHA exactly `4a3c3053f512f583b388e9af3e80321497e361d2`, App **healthy** (read-only root), PostgreSQL **healthy**, canonical migration ledger **299**, HMS medicine reference rows **0**, Pharmacy batch rows **0**, enabled Pharmacy products **0**, verified operators **0**, global approval **false**.
- Live `GET /api/ready`: **HTTP 200**; anonymous `GET /api/shops/:shopId/pharmacy/activation-readiness`: **HTTP 401**; Pharmacy price-quote when activation switch OFF: **HTTP 404**. This verifies route protection and continued fail-closed selling; authenticated Owner UI in production remains a separate manual UAT step.

## Actual behavior
- Owner can open **Product Catalog → Pharmacy প্রস্তুতি**. It is compact, closed by default, fetches on opening and refreshes on request. Shows 8 blockers/technical checks and aggregate evidence counts. Never exposes patient, credential or seller-private transaction details.
- All results use server `READ ONLY REPEATABLE READ` transaction and fresh Owner/shop membership check. External HMS source licence is explicitly **not known from the database**; always requires independent review. All response shapes set `saleAllowed:false`, `activationAuthorized:false`, `noWrites:true`. No button or endpoint can activate Pharmacy.
- QA before release on exact source: canonical PG18 migrations **299/299** with replay and real MRP/GRN/checkout/Owner readiness **16/16 PASS**; readiness policy **3/3 PASS**; 360px Chromium **10/10 PASS**; full TS and build **PASS**. Concurrent Smart Purchase Scan QA independently reproduced as pure **7/7**, PG18 **6/6**, Chrome **3/3 PASS**.

## Not done or inferred
- No licensed HMS/DGDA/MedEx feed imported or published, no Pharmacy global approval or verified OTC product/operator, and no physical Android signoff. A successful readiness report is **not** a legal or clinical approval to sell or dispense.
- Genuine operational activation remains **HOLD** until independent source ownership/licence evidence, exact source count+SHA and required independent regulatory/operator/merchant approvals; no implicit auto activation.
- Release script is pinned to initial 299-schema/predecessor image and must not be reused as a generic future deployment.

## Links
- [Readiness design, controls and test gates](POS-OPS04-READINESS-20261212-BN.md)
- [Earlier code/schema-only live release](POS-OPS04-CODE-SCHEMA-LIVE-20261212-BN.md)
