# Billing compact checkout / optional cashier onboarding — live release

**Date:** 2026-11-09 (Asia/Dhaka). **Deployed application source:** `aa22f1252be12be71b3afef50f5138a7f4a74d48`. Public URL: https://billing.ozzyl.com/. Deployment through the existing dedicated Docker Compose and Cloudflare Tunnel, **no database migration**.

## User-visible changes
- Dashboard onboarding now has **3 mandatory steps**: shop contact/profile, first active product, first invoice. An invited second CASHIER is optional and is **not counted as a required stage**. Owner is already authorized to issue bills; no artificial promotion, role change or extra permission was made. When all three are true, the guided setup card disappears entirely. Printer acceptance remains manual.
- Compact cashier POS replaces permanently displayed introductory copy with a small heading. Search/barcode are side by side on wide screens, noncritical tips are in expandable details, transient notices are small and dismissible, and panel padding/spacing are reduced.
- On desktop screens at least 1100x740 CSS px, the work layout uses the viewport with independently scrollable product list, bill lines and checkout; tall carts do not force the entire page down. Short/zoomed or mobile viewports retain natural document scrolling and the existing mobile checkout action. Scrollable panels have accessible names and keyboard focus.
- Money, discount, tax preview, customer matching, payment, reservation, ledger, role/access and invoice idempotency logic did **not** change.

## Source QA
- Exact source Node/PostgreSQL test suite in two dedicated local disposable DBs: **139 PASS / 0 FAIL / 26 SKIP**.
- Dedicated isolated product-media API QA: **5 PASS / 0 FAIL / 0 SKIP**. Operations suite: **18 PASS / 0 FAIL**. Production dependency audit: **0 vulnerabilities**.
- Vite/ESBuild production build and TypeScript: PASS.
- Local Chrome Playwright: **17/17 batches PASS** covering 33 specs on the compact candidate. Final small CSS refinement and labelled scroll-region additions were followed by an additional targeted Chrome onboarding/checkout batch and fresh TypeScript/build PASS. The new test checks ready Owner with no second cashier, incomplete guide, desktop widths 1120/1280/1360, internal long-invoice scrolling and 390 px mobile overflow. Previous CSV onboarding test updated from four to three required steps.
- All browser/integration DB fixtures were random isolated local QA databases removed after testing. Existing merchants/production databases were not used as test fixtures.

## Production gates and actual evidence
- Storage capacity: `/data` HEALTHY, approx. 479 GiB free.
- Compose config with `compose.yml` and `compose.retail-media.yml`: PASS. Private media bind mount maintained.
- **Before restart:** encrypted production PostgreSQL + private WebP media R2 backup, download SHA-256 and isolated restore PASS; archive `ozzyl-billing-2026-11-09T01-12-53.573Z-578a6c2e.pgc.gcm`, **1 media object / 1 active DB media reference** reconciled.
- Built runtime app image `ozzyl-billing:public` from exact tested `aa22f1252be12be71b3afef50f5138a7f4a74d48` source, then recreated **only `ozzyl-billing-app-1`** with both Compose files. No PostgreSQL volume reset or migration run.
- App and PostgreSQL containers: `running/healthy`; tunnel: `running`; app image ID matches the newly built image; persistent `/app/product-media` host bind present and writable.
- Local `/api/ready`: `{"ok":true}`; public configuration: signup enabled. Unauthenticated private product-image URL: expected `401`.
- Checked generated runtime assets: compact CSS, Bengali three-step text and optional cashier note all present. Private media directory still contains 1 WebP file.
- Production DB read-only: latest migration `028_catalog_sku_normalized_unique.sql`, duplicate SKUs 0, media FORCE RLS true, reservation column grant true and media metadata references still 1.
- **After restart:** second encrypted R2 PostgreSQL + media backup/independent restore PASS; `ozzyl-billing-2026-11-09T01-15-12.834Z-77335f0d.pgc.gcm`, **1 media object / 1 active DB media reference** reconciled.
- Protected production env remained outside Git; only a short-lived symlink in this isolated worktree was used for the authorized backup and Compose commands, then explicitly removed.

## Limitations / merchant acceptance
- The broad local Chrome suite used synthetic test merchants; it is not a claim of authenticated real merchant visual testing through Cloudflare.
- Kiosk-style no-document-scroll layout applies only to sufficiently wide/tall screens. When a cart is larger than one pane, that pane intentionally scrolls; mobile and zoomed windows scroll normally. The operator should confirm preferred monitor zoom and field/tab order on their device.
- Actual hardware scanner/thermal printer and manual paper acceptance remain separate. Cloudflare managed challenge should not be weakened to make automated outside HTTP checks PASS.
