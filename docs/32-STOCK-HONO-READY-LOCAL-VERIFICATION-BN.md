# Stock/Barcode agent — Framework-independent hardening ও পূর্ণ Local QA (2026-11-05)

## Branch ও সীমা
- Repository: `rahmatullahboss/ozzyl-billing-saas`
- Isolated worktree: `/data/pos/ozzyl-billing-stock-labels`
- Branch: `feat/stock-labels-agent`; baseline: `96b10ea` (migration 005, ProductCatalog, BrandingSettings)।
- **Current production remains Fastify**. `feat/hono-runtime-parity` এবং অন্যান্য agent-এর invoice/printing/landing worktree স্পর্শ করা হয়নি। No production migration/deploy, Cloudflare config, R2 mutation or GitHub Actions.

## Implemented & hardened
1. Additive migration `sql/006_stock_barcodes.sql`: existing products keep `track_stock=false`, `stock_on_hand=0`; permanent compact unique internal `O...` Code 128; per-shop label preferences; invoice-line product FK; append-only stock movements; forced tenant RLS and least-privilege grants.
2. **Per-product Stock ON/OFF**: Owner can switch tracking OFF even when pieces remain. While OFF, sale with linked product continues without stock deduction; the previously recorded balance is retained. Re-enabling restores counting from that saved balance. Tracking switches write an audit event. Cashier cannot change the setting. Owners should reconcile the saved count before enabling it again if untracked stock has been sold.
3. Domain service `src/stock.ts` contains no Fastify, Hono or runtime Node imports. `src/stock-repository.ts` holds parameterized PostgreSQL operations using a caller-supplied transaction interface. Existing Fastify routes call the same service. Invoice+stock+payments+audit+idempotency share one PostgreSQL transaction; sorted row locks protect concurrent cashiers. OWNER void reverses SALE movements only once.
4. Barcode/QR printing remains browser-local; no paid or server-side native printer adapter. 38×25, 40×30, 50×25, 50×30, 50×50, 60×40, 100×50 presets and arbitrary valid width/height, batch copies, roll/A4/A5, default stock-piece copy count and custom override.
5. `scripts/stock-qa.mjs` creates/uses **`ozzyl_billing_stock_agent_qa` only on loopback 127.0.0.1:55492**, then reruns migration and verification with two automatically chosen free loopback API/Vite ports. This avoids concurrent agents' shared QA migrations revoking permissions or occupying API ports. `scripts/restore-drill.ts` permits this exact named synthetic database, not arbitrary or production targets.

## Verified evidence (synthetic local QA only)
Command: `node --import tsx scripts/stock-qa.mjs verify:release-local`

| Gate | Result |
| --- | --- |
| PostgreSQL migration with 006 | PASS |
| TypeScript typecheck | PASS |
| API/unit tests, including new ON/OFF regression | **15 / 15 PASS** |
| Vite + Fastify build | PASS |
| Chromium Desktop, Mobile, Code 128/QR decode, label PDF geometry and existing receipt/billing regression | **8 / 8 PASS** |
| Browser QR/Code 128 roundtrip after Chromium rasterization at 203/300 DPI | PASS |
| Isolated pg_dump → new throwaway PostgreSQL restore | **20/20 metrics match; forced RLS PASS** |
| Production dependency audit | **0 vulnerabilities reported** |

**Build observation:** Vite warns the main JS chunk is over 500 kB before gzip. Lazy barcode/label bundle remains separate. This is not a failed release gate but deserves later performance review.

## Hono compatibility
- **Architecture prepared, not yet Hono-runtime certified.** Service has no HTTP framework imports. The repository only requires a PostgreSQL transaction/client compatible with its query interface. A Hono/Workers adapter can call the same domain functions, provided the chosen PostgreSQL client on Workers satisfies the transaction/connection semantics.
- No Hono route integration, Cloudflare Workers runtime, Hyperdrive/driver compatibility, or Worker deployment test was claimed. Keep the currently running Fastify service until that migration is separately completed and verified.

## Real hardware UAT still required
- At least one genuine POS Code 128 scanner and 203/300 DPI printers; ideally two scanner models. Print ten copies of each `38×25` and `50×30` at driver paper size and **100%** scale, without browser headers/footers.
- Check physical paper width/height, quiet zones, barcode contrast, per-code 3 scan attempts, labels on curved/reflective packaging, and multi-product batch separation. Record printer model, media, DPI, scanner, successful/failed counts.
- Software roundtrip is **not** a guarantee of a 100% first-scan result on real devices.

## Production gate
Await explicit production deployment authorization. Before it: review main integration, take and verify production backup+restore, run additive migration 006, verify tenant RLS/ACL, billing checkout/replay/void and printer setup on live Fastify. Do not merge incomplete Hono Workers branch.
