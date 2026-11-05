# Ozzyl Billing SaaS — Stock/Barcode integration review (৫ নভেম্বর ২০২৬)

## Scope and owner decisions
- Permanent single PUBLIC SaaS. Current backend: **Fastify 5 + PostgreSQL + React/Vite**. No Hono branch edits/merges or Cloudflare Workers migration.
- Explicitly authorized optional **per-product Stock Management ON/OFF**, internal Code 128 + QR label printing and POS scanner.
- NO purchase, warehouse transfer, supplier/AP, profit/cost accounting, or native paid printing adapter.
- All changes built in isolated worktree `/data/pos/ozzyl-billing-stock-labels` on `feat/stock-labels-agent`, initially based on `96b10ea` (catalog/branding/migration 005).
- Existing PUBLIC production data, R2, Cloudflare, live Docker runtime, other agents' worktrees, Hono candidate and GitHub Actions untouched.

## What changed in this feature
- `sql/006_stock_barcodes.sql`: additive stock + globally unique permanent compact internal barcode IDs + tenant-forced RLS + append-only audited movements + shop-specific physical label dimensions and print-sheet defaults. Existing catalog records remain UNTRACKED, stock 0.
- Owner-only product creation/edit, initial pieces, stock ON/OFF toggle, Stock IN/OUT/CORRECTION with reason, history, per-shop label preferences, batch printing; cashier can scan/sell but not mutate stock.
- Stock OFF with positive historical balance is supported. Sales while OFF do not decrement; turning tracking back ON preserves the last on-hand count. **Owner must reconcile on-hand count before re-enabling if sales occurred while OFF.** Tracking toggle is audited.
- Barcode Code 128 default, QR optional, SVG with quiet zones and integer DPI dot equivalents, browser/PDF/HTML printing, stock-count labels and custom paper sizes. No per-unit serialization and printing is NOT stock movement.
- Stock repository (`src/stock-repository.ts`) and service (`src/stock.ts`) are framework-independent; Fastify HTTP routes remain the current production interface. Hono compatibility is architectural only; Hono/Workers runtime NOT tested or enabled.
- Tracked piece sales and stock decrement share the PostgreSQL invoice transaction with money, payments, audit, idem key. Owner void restocks applicable SALE movements once.
- Printer paper UAT remains mandatory for physical scan-first-rate and actual page dimensions.

## Rebase/merge compatibility
Local `main` advanced from `96b10ea` to `b7144e6` (owner Report Insights, public landing page). Feature branch merged that local `main`; one overlapping TypeScript declaration conflict in `web/main.tsx` was resolved by preserving **both** report visualization types and `Row.productId` barcode scan linkage. Public signup-based Chromium stock test updated to canonical `/signup#signup`, preserving the landing flow.

## QA evidence — isolated synthetic DB and independent ports
`node --import tsx scripts/stock-qa.mjs verify:local` was initially stopped only by the out-of-date stock test's retired landing page button (9/10 browser passed); test adjusted. The subsequently rerun `node --import tsx scripts/stock-qa.mjs test:e2e` passed **10/10**; other `verify:local` phases passed individually: TypeScript, **15/15** API/unit and production build.
`node --import tsx scripts/stock-qa.mjs restore:qa` PASS: 20 matching metrics (money, barcode identities, stock counts/movement hashes, invoice-linked products, preferences) and forced RLS; temporary restore container deleted. `npm audit --omit=dev --audit-level=high`: **0 vulnerabilities**. Dedicated source DB: `ozzyl_billing_stock_agent_qa` on localhost 55492. Chromium QA API and Vite use distinct OS-assigned free loopback ports per run to avoid concurrent-agent port conflicts. No production data/DB used.
`browser-tests/barcode-roundtrip.spec.ts`: ZXing decodes Code 128 vectors rasterized by Chrome at 203 and 300 DPI, as well as QR. Browser stock flow verifies creating six pieces, six copies at 38×25, custom 50×30 ten labels, 6+10 batch, scan twice and deduct exactly two pieces; label print alone never deducts. Browser PDF MediaBox dimensions checked.

The canonical full gate `node --import tsx scripts/stock-qa.mjs verify:release-local` subsequently completed successfully in one run: **15/15 API/unit, 10/10 Chromium, TypeScript/build, independent restore 20/20 and audit (zero findings)**. Initial full runs were blocked first by an outdated landing-page test selector and then by an occupied fixed test port; both were resolved and the end-to-end gate rerun PASS.

**Not verified**: real USB/BT scanner and actual 203/300-DPI printer first-scan behavior; print driver physical dimensions. Must print/scan 10 labels at 38×25 and custom 50×30 for each supported hardware, measure true dimensions/quiet zones, test curved packaging and capture scan success attempts. Computer tests are not a substitute.

## Additional latest-main invoice compatibility (54ad984)
The next Fastify `main` adds six invoice templates, dashboard and `sql/007_invoice_templates.sql`. Both stock and invoice modules are now preserved together. Migration order is explicitly `005_catalog_receipts.sql → 006_stock_barcodes.sql → 007_invoice_templates.sql`; shared `web/StoreTools.tsx` retains both the stock-label controls and receipt template chooser. A new invoice studio browser test required waiting until email verification established the session before fetching `/api/me` (a test synchronization fix; no receipt CSS change).

With this latest integration: TypeScript, **15/15 unit/API**, Vite/Fastify production build and **12/12 Chromium tests PASS** (including long 50-line Bengali A4 invoice, stock scanner/labels and 203/300 DPI software decode). Physical printer/scanner first-scan is still unverified.

## Owner-facing stock resume guard (additional local regression)
When an OWNER edits a saved product and changes tracking **OFF → ON**, the UI displays the previously retained count and warns that untracked sales have not reduced it. The Save action remains disabled until the owner acknowledges a physical count or commits to a correction **before the next tracked sale**. Turning tracking OFF also explains the frozen count. This is a frontend guard and **not** a server-side guarantee of physical reconciliation; direct API callers can still toggle, so the OWNER remains responsible for accurate count. The updated Chromium stock E2E now covers OFF → ON warnings, disabled Save, confirmation and retained count; all 12 Chromium tests and TypeScript passed on the feature branch.

## Production release evidence (2026-11-05)
Local synthetic QA is documented above and must not be confused with hardware certification. Production release was subsequently granted standing owner authorization. Runtime source `4372266cdf560441dc440f68b7df47714f521901` was pushed to GitHub `main`; Docker image was built, additive PostgreSQL migrations applied and app/DB healthy (`/api/ready` returned HTTP 200). Stock, catalog, finance and invoice tables all passed forced RLS checks. Signup enabled with a 14-day trial. Production encrypted R2 backups both before and after deployment passed remote checksum and independent restore. Chromium live HTTPS landing-to-signup navigation returned HTTP 200 and displayed the signup form, without creating an account. **Real physical scanner/printer UAT and production write-path acceptance are not certified.** Never merge incomplete Hono branch or force push. GitHub Actions stay disabled.
