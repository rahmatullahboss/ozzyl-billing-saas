# A00 — Combined G10 Finance + Auth/G12 + Barcode 080 reconciliation (2026-11-14)

## Scope and exact tested source

A00 reconciled the new `main` barcode/GTIN label+scanner implementation (`622bd2ad8b6c367433e6d14490ef685fddf5d04a`) against the previously integrated G10 noncash Finance, G12, Auth, storefront 066, warranty 067 and inventory 068/069 source. `src/app.ts` merged automatically, the only Git content conflict was the migration manifest. Canonical migrations now contain **66 ordered files** through `080_product_manufacturer_barcode_aliases.sql`, preserving every historical file 001–065 and existing provisional 066–069.

CP88 source recovery lineage is now pinned to exact `040–080` filenames/order, with 66 candidate entries and immutable original 61-row archive Coupon 065 prefix. A real archive from 61 through 065 would require **5** ordered forward migrations 066–069 and 080; second replay **0 applied / 66 skipped**. The six restricted NOLOGIN role bootstrap, historical checksum validation, RLS and effective-ACL guards are unchanged. `070` G12, `079` G10, and unnumbered Auth DELETE lockdown stay unregistered, approval-pending.

## A00 independent source QA

- **6 native PostgreSQL 18 shards:** **933 total / 918 PASS / 0 FAIL / 15 SKIP**, all six isolated 66-schema migrate/replay and local synthetic restore checks PASS:
  - shard 1: 150 PASS / 0 FAIL / 4 SKIP
  - shard 2: 168 PASS / 0 FAIL / 1 SKIP
  - shard 3: 127 PASS / 0 FAIL / 2 SKIP
  - shard 4: 165 PASS / 0 FAIL / 1 SKIP
  - shard 5: 155 PASS / 0 FAIL / 2 SKIP
  - shard 6: 153 PASS / 0 FAIL / 5 SKIP
- Main Barcode 080 broadened camera scanning to accept checksum-valid EAN13, EAN8 and UPC-A as padded GTIN14, retaining internal Ozzyl Code128 and rejecting arbitrary URL/contact/text. Corrected stale `tests/native-camera-scan.test.ts` to preserve invalid-EAN denial and explicitly test valid EAN13. Independent shard 4 rerun PASS.
- Real Fastify/PG18/Chromium Auth/G12 suite at initial exact merged SHA `d28cf44ffc7f61a36e3dac4d94ac7e9f039781bd`: PASS, **20 positive / 32 negative G12** incl. nine privilege escalation denials, canonical 66 apply/replay; disposable Docker removed.
- Real PostgreSQL 18 G10/079 canonical writer/financial report runner: PASS, 28 PASS result markers incl. approved noncash allocation, genuine stock/return/checkout rollback, authenticated owner report and browser. 079 unregistered. Real G12/070 retention PG18 suite: 16/16 PASS (plus separate synthetic checks); 070 unregistered.
- Static source tests: CP88/G11 30/30; Migration/F6 21/21; Barcode+retail 22/22; G10 Finance focused 11/11, TypeScript and React/Fastify production build PASS. Barcode Chromium vector symbol roundtrip (Code128, QR, EAN13/EAN8/UPC-A at 203/300 DPI) **3/3 PASS**. Browser rasterization does NOT certify actual hardware printers.
- **Important**: six-shard local restore evidence does NOT retrieve authentic private R2 WebP bytes or certify all effective restored production ACLs. No production migration, provider/finance write, Docker release or R2 operation.

## Production release HOLD (cannot be completed from this connected QA session)

- Last source-observed daily backup cron still executes an old `auth064` checkout `e795f908...`, not the 065-aware reviewed backup/restore runner. 14 Nov failed at isolated PostgreSQL restore-check after DB R2 ciphertext upload/download, before paired private-media creation. Cron restore omits `ozzyl_coupon_writer` required by migration 065; source-level incompatibility proven, but literal child `pg_restore` stderr unavailable.
- Last paired successful DB+media marker **2026-11-13T03:25:01.465Z**. Backup freshness remains `STALE_OR_NOT_PROVEN`. As last checked, live database had 61 migrations through 065 and app healthy. Continuous PITR not available (`archive_mode=off`), not silently enabled.
- Independent authorized genuine **non-CI** production R2 DB+media AES-GCM GET/decrypt/restore, 61→66 checksum upgrade/replay, 6-role effective ACL/RLS, authenticated Tenant/Owner/Cashier readback, real physical PostgreSQL COMMIT socket-cut and financial exactly-once, achieved RPO/RTO and app-only failback remain **unproven**.
- Remote operator connector devices available in this session are offline. Do not bypass source/CI guards, modify old cron or run privileged R2 writes from a synthetic test. Only an explicitly approved authorized production operator release session may perform the fresh paired backup and subsequent guarded cron alignment.

## Release decision

**PR #30 stays DRAFT/HOLD.** A00 source is integrated and tested; not production-certified. G10 Exchange posting, G12 Hold, G11 posting/Marketing remain default OFF, with 070/079/Auth ACL and provider approvals outstanding. Physical merchant scanner/label printer UAT remains separate.
