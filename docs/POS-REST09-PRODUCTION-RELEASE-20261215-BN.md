# REST-09 — Production Release (Verified, 15 December 2026)

**Status: SOURCE + DATABASE + APP LIVE VERIFIED. New financial posting activations: OFF.**

- GitHub repository: `rahmatullahboss/ozzyl-billing-saas`
- Implemented through [PR #156](https://github.com/rahmatullahboss/ozzyl-billing-saas/pull/156), merged into Main commit `b29aa8fb4b86f725d43c01323870f036783134c8`.
- Production image: `ozzyl-billing:rest09c-b29aa8-20261215`, image source label `b29aa8fb4b86f725d43c01323870f036783134c8`.
- Previous rollback image: `ozzyl-billing:gl05at-rs-refund-evidence-readonly-20261215`, original source `678578f4b003add4e334dbd31d2138b1ef0f8c0a`.
- Live Production PostgreSQL 18 migration ledger: **334/334**, last `348_restaurant_prepared_recorded_refund_restricted.sql` (previous ledger 328; canonical migrator **applied 6**).
- Release host: actual `pcare`; access exclusively via connected **`$pos` connector**. Desktop Commander is not used.

## Verified acceptance and provenance

1. **Git/Main integration:** REST09 financial writer and Owner UI branch combined with latest Main in an isolated clone, non-force push, PR #156 officially merged. Source tree is exact Main commit, with 27 reviewed runtime/SQL file changes against the previous running app source; package-lock and Dockerfile unchanged.
2. **Full application build:** `npm ci` (333 dependencies) and `npm run build` — full TypeScript, Vite Web and backend/Migration bundles PASS. Initial 9 TypeScript errors were resolved in the task branch.
3. **Unit regression:** 56/56 Restaurant/GL/COGS/Refund/Retry tests PASS on `pcare` after integrated Main refresh.
4. **Native PG18 financial/negative QA:** six distinct isolated native PostgreSQL 18 runs applying all 334 migrations — PASS. Tests include original Invoice + Payment + COGS GL, exact Refund replay, different-key second Refund rejection, cross-shop/role denial, permission default-OFF, missing original GL atomic rollback, genuine food waste and no raw ingredient restock.
5. **Real Fastify/PG18 HTTP acceptance:** actual Fastify application against disposable PG18 with authentic Owner/Cashier/foreign Owner synthetic sessions; authenticated capability allowed only for Owner, anonymous/Cashier/foreign Owner denied. Two simultaneous same-key requests yielded one first record and one exact replay, **one Refund + one recorded GL + one receipt**, no ingredient restoration, alternative key blocked, HTTP refund gate OFF rejected.
6. **React UI:** six Restaurant TSX components transpile PASS, strict Owner Refund/Readiness/Cost TS PASS, three React DOM interaction tests PASS (source identity drift, preserved same Request ID, corrupt browser storage denial). This is not a manual merchant-browser UAT.
7. **Production clone proof:** actual latest encrypted Production database backup restored in a disposable PG18 container; **canonical migrator 328→334 PASS**, 328 earlier immutable checksums verified, 6 new migrations applied, second replay applied 0, existing Invoice/Payment/GL/Refund/Stock counts invariant, new RLS enforced, both SQL authorities remain OFF.
8. **Backup/Recovery:** encrypted database R2 upload/download checksum match, independent PG18 restore, private-media R2 checksum/restore and metadata reconciliation PASS. Canonical read-only daily backup audit `FRESH_DB_MEDIA_RESTORE_MARKER` exit 0, last complete paired proof `2026-12-15T09:46:21.775Z`. The scheduled backup uses persistent `/data/pos/ozzyl-billing-backup-runner` (existing concurrent scheduling update was preserved). The broken Watchdog cron was repaired to use the stable Production directory. Older backup scripts archived before replacement. No live database mutation occurred during backup recovery.
9. **Image parity / Composition:** code-only overlay image inherited *all* previous `org.ozzyl.*` labels and all runtime image safety settings; exact server, migrator, Web and SQL348 artifact SHA-256 matched. Release Compose preflight PASS with **136 existing overlay files**, identical Postgres Compose hash, exact runtime environment preserved. New image added as a single app-image-only overlay.
10. **Actual guarded Production release:** used a version-pinned source and image, rechecked backup/storage/PG18 health/immutable 328 history and active container IDs, then ran the **canonical migrator in a one-off restricted Compose service** (6 applied, 328 skipped). Deployed code-only image through the existing Compose overlays with no-deps/no-build/pull-never. Post-release independent checks: `REST09_PRODUCTION_LIVE_VERIFIED`, app healthy, PostgreSQL container unchanged, schema 334, original financial/stock record counts unchanged, app security/environment/mounts unchanged, anonymous Refund read/write blocked, rollback not required. Exact execution output and guarded status stored under private `/data/pos/ozzyl-billing-production/logs/rest09c-b29-release-20261215.log`.

## Financial controls and remaining activation boundary

**Live source and schema do not mean irreversible Refund/Ingredient transactions are enabled.** Production leaves `OZZYL_RESTAURANT_PREPARED_WRITER_ENABLED`, `OZZYL_RESTAURANT_PREPARED_BILLING_ENABLED` and `OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED` **not enabled**. SQL343–348 posting/Refund authorities are also OFF (0 enabled rows). Restaurant configuration, source evidence, Owner role, correct invoice/payment/GL and separate access gates must be proven before any shop-specific controlled activation.

The recorded-only Refund stores a financial journal and receipt. It does **not** send cash, initiate a bank/mobile-money payout or return consumed cooked-food ingredients to raw Stock. Partial/unsupported Refund routes and unproven source reconciliation stay fail-closed.

**Roll back app code only** if a later unrelated runtime problem arises: restore previous image via the original 136 Compose overlays and verify health. Forward additive migrations 343–348 are intentionally **not** destructively rolled back; leaving both write gates OFF maintains safety. Never drop or modify financial data to satisfy a deployment rollback.

**Owner UAT:** source/schema deployment is complete; an authorized Owner may validate the running UI. A controlled business activation is a separate explicit operational procedure, with evidence and tenant scope. Native Android package publication is not part of this server release.

[Pre-release historical HOLD ledger](POS-REST09-RELEASE-HOLD-20261214-BN.md) · [Master tracker](POS-MASTER-TRACKER-BN.md) · [QA policy](QA-RISK-BASED-NO-DUPLICATE-TESTS-20261114-BN.md).
