# PRC-01 — Global Price Center Production Release (2026-12-11)

**Status:** **LIVE VERIFIED** on existing Ozzyl Billing SaaS at https://billing.ozzyl.com/.

## Exact source and scope

- Feature PR [#153](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/153), merged Main `e5b3be9f8f610fd4ac616e80adf5368de8ece2aa`.
- Scoped release scripts PR [#154](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/154), merged Main and deployed **source SHA `76fe71d5fceb8d9aad8c459ff6b3c5cbc99f1b6f`**.
- Production Docker image: `ozzyl-billing:prc01-global-price-20261211`. Previous preserved rollback image: `ozzyl-billing:gl05bn-receipt-picker-20261211`.
- Same Fastify + PostgreSQL18 + React/Vite/Capacitor shared Web UI. Owner Product Catalog → Global Price Center. General goods only; Pharmacy MRP remains an independent guarded path. No new GL, finance, sales or secondary price ledger.
- All historical `org.ozzyl.*` image feature/security labels verified inherited from old running image; G07/G08 build/runtime still true. Exactly **95 previous Compose configuration overlays** preserved, with only `app.image` and `migrate.image` updated.

## Scoped read-only production admission

- `npm run storage:preflight` PASS immediately before cutover: /data 204.51 GiB / 14.43% free.
- `node scripts/a00-audit-backup-freshness-readonly.mjs --require-paired-media` PASS: canonical DB+private media encrypted backup restore verified, marker **2026-12-11T05:32:53.905Z**; no new backup or restore manually triggered.
- `node --import tsx scripts/prc01-live-readonly-preflight.mjs --image-built`: **PRC01_RELEASE_PREFLIGHT_PASS**. Previous image and PostgreSQL container Healthy, exact 286 historical schema checksum receipts match reviewed manifest, pending migrations precisely SQL301–310. 95 Compose overlays and image-only differences PASS; no production writes in preflight.

## Database / release actions

- Guarded `node scripts/prc01-guarded-live-cutover.mjs --apply` completed successfully.
- Applied **10 forward-only canonical migrations (SQL301–310)** already in Main, covering Restaurant setting/floor/ticket scaffold, HR master/attendance/leave, Asset register, CRM leads/activities and Budget plans. No migration created by PRC-01.
- Production migration receipts **286 → 296**. Migration and App image both sourced from the same pinned Main SHA; production PostgreSQL container preserved.
- Replacement app image started Healthy; former image remains available for rollback.
- Final guarded script result **`PRC01_LIVE_VERIFIED`** with exact `sourceSha` above.

## Post-cutover smoke

| Check | Result |
| --- | --- |
| Current App image | `ozzyl-billing:prc01-global-price-20261211` |
| App and PostgreSQL18 Health | PASS |
| PostgreSQL container unchanged | PASS |
| Canonical receipts | **296** |
| Local API `/api/ready` | **HTTP 200**, `ok:true` |
| Local API `/api/public-config` | **HTTP 200** |
| Anonymous `GET /api/shops/:shopId/retail/price-center` | **HTTP 401** |
| Existing Compose overlays | **95 preserved** |
| Merchant price mutation during deploy | **0** |
| Historic invoice mutation during deploy | **0** |

Affected predeploy isolated QA: **296/296 PG18 migration + replay**, **11/11 real Price Center API/security/atomicity**, **7/7 exact-money/domain**, **3/3 mobile Chromium 360px**; `npm run typecheck` and `npm run build` PASS after minimal related Main ShopActor/Restaurant/Medicine/GL typing corrections. Exact focused Restaurant settings tests **3/3** and GL source contract tests **14/14** PASS. Physical Android-owner UAT remains a postdeployment activity; no native APK/AAB release was performed.

**Scope limitations:** Global Price Center edits default ordinary retail prices after explicit Owner preview/approval only. Other selling units, wholesale, regulated Pharmacy batches and original supplier cost events use their existing controls. The bulk publisher rechecks exact old price/cost/version under tenant locks and idempotency. No automated real supplier feed or mass automatic merchant price updates. Local source QA and production anonymous smoke do not prove every merchant's authenticated UAT; owner can exercise the newly live UI.

**Audit fact:** This document is written after the verified release and does not itself trigger any new deployment, database migration, backup or stock/financial event.
