# Ozzyl Billing — Current POS Release Register & Outstanding Merchant Acceptance
Date: 2026-11-09 (Asia/Dhaka)
**Purpose:** single current-status entrypoint. Historical checkpoint documents 00–18 reflect their own timestamps; do not treat their original "not deployed" labels as current.

## Actual current state
- Public POS URL: https://billing.ozzyl.com
- Application code deployed: `2768de44bdf88e296dd3029b5ee5dffb80058518` (Owner nonfinancial printer/scanner self-test; includes prior cashier full-catalog search).
- Latest source GitHub `main` at this release: `2768de4` (subsequent documentation-only commits do not automatically change runtime).
- Docker runtime image: `sha256:d24694c6a294884a07b6f299de9c6ff5295bead064edd60fe558f4fe965ad87e`.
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
9. Owner Printer/Scanner Self-Test in existing Store and Bill Design: typed/scanner Enter input is counted locally and synthetic multilingual paper-size popup can be printed without any invoice/payment/stock write. This is **not physical device certification**. See [19 — Production Self-Test Release](19-DEVICE-SELF-TEST-PRODUCTION-20261109-BN.md).

## Evidence summary (relevant final checkpoints)
- Current source `2768de4`: backend 163 PASS / 0 FAIL / 4 gated SKIP, 7 stock tests, 18 ops tests, **17/17 Playwright batches and 33/33 spec files PASS**; new self-test browser spec confirms scanner input, synthetic POS58/POS80/A5 print popup and 0 invoice POST. Earlier cashier deep-SKU Chrome test remains included.
- Build/typecheck PASS. Minified initial JS ~504.62 KB (before cashier full-text-search ~502.98 KB); no measured production p95 performance claim.
- **New disposable local synthetic performance baseline:** 10,000 products, p95 deep-SKU/common/missing ~39/30/50 ms; 20,000 products ~76/76/81 ms via authenticated Fastify `app.inject` (40 samples/scenario, 5 warmups). Tenant isolation and Cashier cost privacy PASS. These results are NOT network, browser, production or hardware p95. See [16 — Catalog Search Synthetic Performance](16-CATALOG-SEARCH-SYNTHETIC-PERFORMANCE-BN.md).
- Deployment: app-only image transition; guarded migrator applied 0 new migrations, skipped all 24, schema unchanged.
- Fresh pre/post release encrypted R2 backup + checksum and independent restored-copy PASS. Latest postbackup `ozzyl-billing-2026-11-08T23-45-45.449Z-9823c8c3.pgc.gcm`, SHA256 `eda35b5fd29fc21daf0c48f2bd80ef1930df8f5cdafb944a9526c2caf39ab10d`; two-tenant RLS, least privilege and 7/7 financial integrity PASS, 11 original invoice records preserved. Media object count 0.
- No production merchant bill or payment was created for QA. Do not equate read-only public Chrome smoke with authenticated merchant operator/UAT.
- Canonical source release reports: `06`, `08`, `10`, `12`, `14`, `19` in this directory; see 17–18 for synthetic media and hardware self-test QA.

## Unverified acceptance gates — merchant/operator participation required
| Test | What operator must demonstrate | Evidence to record | Current |
| --- | --- | --- | --- |
| Owner+cashier account | Authorized shop Owner can manage catalog, Cashier can only access allowed products | tester role, test shop ID (no personal identifiers in report), PASS/FAIL, timestamp | NOT RUN |
| More than 200 real products | Cashier can find and add late SKU by typing, via Enter and click | product dummy SKU, screenshot without PII, elapsed time | NOT RUN LIVE |
| USB/BLE barcode scanner | Use Owner device self-test to confirm Enter-input, then verify 2 scans at stock=2 and 3rd blocked in an authorized nonfinancial draft | scanner model, firmware, OS, redacted draft evidence | BROWSER INPUT PASS / PHYSICAL DEVICE PENDING |
| Thermal receipt | Open Owner synthetic printer sample for POS58/POS80, physically verify Bangla glyphs, margins, feed and cutter | printer model, paper width, browser/OS, legible photo | SYNTHETIC POPUP PASS / PHYSICAL DEVICE PENDING |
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
