# Ozzyl Billing — Customer/Search Top Row + Separate Quick-Add: Production Release

**Date:** 2026-11-09 (Asia/Dhaka).
**Deployed application source SHA:** `9953de07e40e1018f7ad22eeb77b5d4bb11a2ab5`.
**Live:** https://billing.ozzyl.com/ (dedicated Docker app and Cloudflare Tunnel).

## Changes (presentation only)

- Customer mobile/name and product search/barcode now share the same top row in the left cashier work area on desktop.
- Quick-add product cards and server search results live in an independent, left-column full-width strip below that first row; overflow scrolls inside the strip. Existing keyboard shortcuts, barcode Enter, image/stock badges and add-to-cart handlers are unchanged.
- The enlarged bill-item editor takes the remaining usable viewport height. Desktop checkout remains visible; mobile (<=680px) stacks the sections and keeps existing horizontal quick-card swiping and fixed checkout actions.
- No changes to customer/account identities, invoice pricing/discount/payment logic, stock, purchase/supplier models, permissions/RLS, printed receipts, migrations or database records.

## Source tests before release

- Fresh isolated PostgreSQL Node suite: **153 PASS, 0 FAIL, 28 SKIP** (skips not counted as passes).
- TypeScript and production client+API build: PASS.
- Private product-media API/RLS: **5 PASS, 0 FAIL**. Operations tests **18 PASS, 0 FAIL**. Production dependency audit **0 vulnerabilities**.
- **20/20 Chrome/Playwright batches PASS**, **40 browser specs** in distinct disposable PostgreSQL databases, all removed after tests.
- New browser spec tests desktop 1440/1366/1120/1024, stacked/mobile 960/768/390/320, customer/search adjacent, quick-strip below and cart below, first quick-add card entirely visible, no horizontal overflow, >=190px bill editor, 10-line cart internal scroll, confirm in viewport, and existing mobile controls. Existing discount, barcode and receipt regression tests stay PASS.
- Synthetic browser-merchant tests and recorded QA screenshots are not a substitute for the actual owner's logged-in browser acceptance.

## Release and recovery evidence

- Exact tested source committed and non-force pushed to GitHub `main`: `9953de07e40e1018f7ad22eeb77b5d4bb11a2ab5`.
- Disk preflight HEALTHY: `/data` 456.82 GiB free (~32.25%); app and PostgreSQL containers healthy before deploy.
- Docker config with `compose.yml` + `compose.retail-media.yml`: PASS.
- **Pre-release encrypted PostgreSQL + product-media R2 backup**: `ozzyl-billing-2026-11-09T08-58-20.001Z-a313d8be.pgc.gcm`; downloaded checksum MATCH, isolated PostgreSQL RESTORE PASS, media RESTORE PASS, **1 WebP object and 1 active DB reference** reconciled.
- Built `ozzyl-billing:public` from the exact source SHA. Recreated **only** `ozzyl-billing-app-1` using two Compose files and `--no-deps`; no production DB migration, volume wipe, stock/ledger change or unrelated container restart.
- Post-deployment app and PostgreSQL both running/healthy; Cloudflare Tunnel running; app running image ID equals freshly built image; media bind mount writable and 1 WebP object present.
- Local `/api/ready` -> `{"ok":true}`; public signup config available; unauthenticated private media route returns expected HTTP **401**.
- Deployed static bundle inspection confirms new `pos-entry-row`, `pos-quick-panel`, desktop cart-height CSS and matching client component DOM classes.
- Production DB read-only status: latest migration `030_supplier_purchase_drafts.sql` remains, `product_media` FORCE RLS true, `invoice_lines.reserved_pieces` update grant true, and media active references 1.
- **Post-release encrypted R2 backup**: `ozzyl-billing-2026-11-09T09-00-29.678Z-35b35d9e.pgc.gcm`; downloaded checksum MATCH, isolated PostgreSQL RESTORE PASS and media RESTORE PASS, **1 object + 1 active DB reference**.

## Remaining merchant visual acceptance

- Reload the live Demo billing page at the merchant's preferred browser zoom/monitor height, inspect the top row, confirm quick-add scrollbar can reach older products, and check 5–10 invoice lines are easy to view and edit without losing the confirm control.
- Physical barcode reader and thermal printer tests remain owner/hardware acceptance, not claimed from the synthetic Chrome tests.
