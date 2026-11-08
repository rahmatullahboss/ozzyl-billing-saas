# Ozzyl Billing — Current POS Release Register & Outstanding Merchant Acceptance
Date: 2026-11-08 (Asia/Dhaka)
**Purpose:** single current-status entrypoint. Historical documents 00–14 reflect checkpoints at their own timestamps; do not treat their original "not deployed" labels as current.

## Actual current state
- Public POS URL: https://billing.ozzyl.com
- Application code deployed: `77ec802406d297b12c98d9872f27120f4283bba1` (cashier full-catalog text search).
- Documentation-only GitHub `main` head at update: `aaaf8361ea58c7dde3fddde5f1d89b41bc13e61b` (may advance with this document); documentation SHA is **not** the live runtime SHA.
- Docker runtime image: `sha256:c9f2a7fd441f0ae329bb7b7c480e24d4df4d24256ea2ab510a29a1b338592a57`.
- Production PostgreSQL schema: 24 canonical migration ledger entries; 24 FORCE-RLS tables; migration 028 normalized per-shop SKU unique index.
- Read-only recheck: app+postgres healthy, Cloudflare tunnel running, `/api/ready` returned `{"ok":true}`; public and anonymous access gates previously PASS. No merchant invoice needed or posted for this check.
- Production media currently 0 file objects and 0 active references in last encrypted R2 backup. Therefore **real merchant nonempty file + metadata recovery remains uncertified**. A separate controlled one-file encrypted private R2 synthetic QA roundtrip (80-byte WebP) PASS, with production media untouched; see [17 — Nonempty Media Synthetic R2 & Hardware UAT](17-NONEMPTY-MEDIA-SYNTHETIC-R2-AND-HARDWARE-UAT-BN.md). This does not certify an actual populated merchant archive.

## Delivered features (source + live)
1. Scanner and quick-add aggregate stock including reserved stock, checked server-side on actual financial writes.
2. Invoice acknowledged POST separated from receipt GET recovery (no second POST after known commit); stable idempotency-key retry on unknown POST result, no premature new-bill reset.
3. Temporary Hold/Recall (max 5 per tab), no server persistence/reservation, cleared on session/permission change.
4. Fullscreen Billing design without sidebar, public “Ozzyl Billing” branding, secondary React modules lazy loaded.
5. Owner CSV product import with validation, review, atomic 250-item transaction, stable idempotency, canonical barcode/initial stock audit.
6. Owner guided onboarding checklist drawn from real database facts; no false automated printer approval.
7. Owner catalog pagination/search across entire tenant; normal Cashier list 200 active products; per-shop normalized SKU uniqueness (migration 028).
8. Cashier name/SKU/barcode text search across whole shop with 250ms debounce, capped to 8 results, safe keyboard/click add. Original barcode scanner path unchanged.

## Evidence summary (relevant final checkpoints)
- Exact source `77ec802`: backend 163 PASS / 0 FAIL / 4 gated SKIP, 7 stock tests, 18 ops tests, 16/16 Playwright batches and 32/32 spec files PASS; targeted Chrome test with over 260 synthetic products and deep SKU Enter/click PASS.
- Build/typecheck PASS. Minified initial JS ~504.62 KB (before cashier full-text-search ~502.98 KB); no measured production p95 performance claim.
- **New disposable local synthetic performance baseline:** 10,000 products, p95 deep-SKU/common/missing ~39/30/50 ms; 20,000 products ~76/76/81 ms via authenticated Fastify `app.inject` (40 samples/scenario, 5 warmups). Tenant isolation and Cashier cost privacy PASS. These results are NOT network, browser, production or hardware p95. See [16 — Catalog Search Synthetic Performance](16-CATALOG-SEARCH-SYNTHETIC-PERFORMANCE-BN.md).
- Deployment: app-only image transition; guarded migrator applied 0 new migrations, skipped all 24, schema unchanged.
- Pre/post fresh encrypted R2 backup: both restored and checksum matched. Postbackup `ozzyl-billing-2026-11-08T14-40-35.323Z-ac1393a7.pgc.gcm`, SHA256 `29c7b6568deb8053229b3744b3be84b5648d96a3a90c136288b0c544a04b684d`, independent restored-copy two-tenant RLS and 7/7 financial integrity PASS; 11 original invoice records preserved.
- No production merchant bill or payment was created for QA. Do not equate read-only public Chrome smoke with authenticated merchant operator/UAT.
- Canonical source release reports: `06`, `08`, `10`, `12`, `14` in this directory.

## Unverified acceptance gates — merchant/operator participation required
| Test | What operator must demonstrate | Evidence to record | Current |
| --- | --- | --- | --- |
| Owner+cashier account | Authorized shop Owner can manage catalog, Cashier can only access allowed products | tester role, test shop ID (no personal identifiers in report), PASS/FAIL, timestamp | NOT RUN |
| More than 200 real products | Cashier can find and add late SKU by typing, via Enter and click | product dummy SKU, screenshot without PII, elapsed time | NOT RUN LIVE |
| USB/BLE barcode scanner | 2 scans accepted at stock=2, 3rd blocked, scan doesn't double add under rapid input | scanner model, firmware, OS, exact invoice-safe draft behavior | NOT RUN WITH DEVICE |
| Thermal receipt | Bangla glyphs, item totals, margins, paper feed, cut behavior on POS58 and POS80 | printer model, paper width, browser/OS, legible photo | NOT RUN WITH DEVICE |
| A4/A5 receipt | Correct columns, totals, footer and no clipping | tested browser/printer and redacted image | NOT RUN ON HARDWARE |
| Auth change | A revoked or signed-out cashier can't access prior held draft or protected product data | role change evidence, 401/403, screenshot redacted | LOCAL QA ONLY |
| Slow/failed network | Retry known receipt GET without duplicate POST; unknown POST preserves stable request key | synthetic device/network profile, bill number from test shop only | LOCAL QA ONLY |
| Real nonempty media restore | Restore a legitimate media asset from encrypted R2 backup and verify bytes/checksum | approved non-sensitive asset, SHA256 source/restored, independently signed evidence | NOT POSSIBLE WITH CURRENT 0-OBJECT SNAPSHOT |
| Production p95 | Capture 20+ privacy-safe measurements of search, scan and receipt from actual authorized devices | time window, device/network, p50/p95, no customer/receipt payload | NOT MEASURED |

## Operational acceptance rules
- Tests that would create invoices/payments must run only on an explicitly authorized test shop using approved synthetic records and existing finance controls; never place test sales on real merchant finances.
- A failed operator test opens a new isolated GitHub task branch, with reproduction and local test, before fresh production backup gates.
- Do not store emails, phone numbers, passwords, customer names, session cookies or API keys in UAT files. Redact screenshots. No dealer program or tenant hardcodes.
- Future priority (not committed work): server-search latency p95 measurements at scale, large-catalog indexing only if measured performance warrants it, cursor pagination only for rapidly changing catalog, and nonempty R2 media restore certification.
- Historical Master Plan (`00`) and Acceptance Matrix (`02`) contain valid 2026-11-08 initial checkpoint statements, not the current live status. This file supersedes their status only, not their evidence.
