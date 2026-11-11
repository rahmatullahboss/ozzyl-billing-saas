# Billing Counter Dark Mode — 11 November 2026

## Scope and code provenance
- Main integration commit: `9f9ca0d39e69b1b016ae8a130a87fdee74dc8e28`.
- Live-only, database-neutral hotfix source: `release/billing-dark-hotfix-20261111`, commit `c5cf59f`, based on the previously running source `37434c8ac2e3fb0d6ae78d3f2d55f079afd43b49`.
- The hotfix changes only `web/retail/theme-tokens.css` and adds `scripts/check-billing-dark-contrast.mjs`. No API routes, backend calculations, RBAC, schema or SQL migrations are changed.
- The live app image is `sha256:510d10b24a9a76dda29dfb82c17eba1c1ff06d9d5376995eca7adce0333f365d` (`ozzyl-billing:darkmode-c5cf59f`, retagged `ozzyl-billing:public`).
- Exact prior live image: `sha256:dd64faf5c44807fbe42b9d77da27e3b37283fcbb638d6eec40476954277b4da6`. Host-local rollback tag: `ozzyl-billing:rollback-pre-dark-20261111`.

## Why this narrow release
At the release, production schema had 35 migrations ending at `039_supplier_paid_return_receivables.sql`, while latest source main included forward migrations through 055. Deploying all main commits would broaden this visual-only fix into unrelated migration and backend releases. The narrow Docker image preserves the running backend source and avoids any database migration. The same CSS patch is committed in main, so the next separately qualified full-main release retains the fix.

## Verification
- Latest-main source: 106 native test files run in nine isolated PostgreSQL batches: 502 tests, 496 PASS, 6 SKIP, 0 FAIL.
- Main and hotfix source: isolated migration/permissions PASS, TypeScript and production build PASS, stock-guard 8/8 PASS, ops 18/18 PASS; focused Billing Counter browser tests (2 spec files) PASS.
- Chromium CSS contrast harness: 17/17 PASS, including customer labels, discounts, checkout buttons, navigation, barcode action, and white print paper.
- Host storage preflight: HEALTHY.
- Fresh encrypted R2 PostgreSQL backup, read-back SHA-256 and independent restore plus private media restore: PASS before release; PASS again after release at 2026-11-11T01:44:52Z.
- Deployed app image healthy, `/api/ready` returned 200, `/api/public-config` returned 200; the served CSS and locally verified CSS were an exact SHA-256 match.
- Schema ledger remained 35 through 039; shop, invoice, invoice-payment and product row counts were unchanged. Ten checked financial/tenant tables retained forced RLS.
- Cloudflare tunnel and database services were not restarted. The Compose operation recreated only `app` with the existing media and restricted cash-refund executor overlays.

## Outstanding UAT and next full release
- Production authenticated visual UAT with a real operator, including mobile dark-mode appearance and physical barcode camera/scanner, was not performed in this automated release.
- Full current-main deployment is a separate release and requires restored-production-copy migration rehearsal for 040–055, independent review and full release gates. Do not silently deploy full main as if it were this CSS hotfix.

## Rollback
On the authorized host, while preserving the current three-file Compose configuration and private environment:
1. Retag `ozzyl-billing:rollback-pre-dark-20261111` to `ozzyl-billing:public`.
2. Recreate **app only** with `--no-deps --no-build --force-recreate`.
3. Verify `/api/ready`, schema ledger and backup health. Do not roll back or touch the PostgreSQL volume.


## Full Owner Workspace Dark Mode parity — follow-on release, 2026-11-11

**Reason:** The initial Billing Counter-only hotfix did not cover the rest of the application. This release extends dark theme readability to all 15 Owner routes, preserving light mode and printed paper.

- Main source commit: 16ce3ef (cherry-pick of production-compatible commit cd072f6).
- Scope: web/main.tsx, web/retail/audit-viewer.css, web/retail/dark-operations.css, web/retail/dark-workspaces.css, and browser-tests/zzz-dark-mode-all-pages.spec.ts. No API, finance, RBAC or migration changes.
- Deployed app image: sha256:315c42c574963c80620708df2c847be9f4dfbd803686af71b16d4393ca7a2b64 (ozzyl-billing:dark-allpages-cd072f6).
- Rollback: ozzyl-billing:rollback-before-allpages-20261111; previous healthy image sha256:510d10b24a9a76dda29dfb82c17eba1c1ff06d9d5376995eca7adce0333f365d.
- Authenticated browser QA using synthetic local owner data: 15 routes x 2 viewport widths (1366/390px) = 30 dark view checks; 0 document horizontal overflow. 5 main light-mode routes x 2 viewports = 10 light-mode checks PASS. Fixed mobile Audit table min-width defect.
- Current-main isolated QA: PostgreSQL migration/permission preflight PASS; TypeScript and production build PASS; stock guard 8/8 PASS, operations 18/18 PASS, all-page Playwright QA PASS. Existing Billing Counter contrast harness 17/17 PASS; printable paper remains white with dark text.
- Before production deploy: host storage HEALTHY, encrypted R2 offsite backup SHA-256 and independent PostgreSQL/media restore PASS. Recreated only app with existing media and restricted cash-refund overlays; no database migration or Postgres/Tunnel restart.
- After production deploy: app healthy, /api/ready OK; live CSS exact SHA-256 match with tested frontend. Schema still 35 migrations through 039. Shops/invoices/invoice-payments/catalog-products row counts unchanged at 4/12/12/7, checked forced RLS 10/10.
- Post-deploy backup at 2026-11-11T03:34:09Z: R2 read-back checksum PASS, independent PostgreSQL restore PASS and media restore PASS.

**Remaining manual UAT:** Some modals, camera/barcode scanners, physical printers and real-user workflow are not certified by synthetic browser QA. Full current-main backend through migration 055 remains undeployed.


## Dark Modal overlay release — 2026-11-11

- **Reason:** The authenticated Dark Mode page audit did not open portal dialogs. A new isolated Chromium test found the Product/Stock Barcode Label dialog still showed pale text on a white printer-profile card.
- **Main source SHA:** \`ecd4ed6a660d77d4ee57b982a99e2ac87c349678\`, containing \`web/retail/dark-overlays.css\`, imported after the page theme, plus \`browser-tests/zzzz-dark-modal-qa.spec.ts\` and a route-ready stability fix in the all-pages audit.
- **Live-only compatible release source:** \`release/dark-modal-live-20261111\`, SHA \`6617042\`, cherry-picked onto the previously deployed \`cd072f6\` source. Changes only CSS, import and isolated Playwright tests; no API, finance calculations, schema, RLS or production migration changes.
- **Live image:** \`sha256:5beaaadf5c2a4a4ac1d64eeb4f1997878e873ff3b25b64cd1fcf6c12ae0c0c64\` (\`ozzyl-billing:dark-modal-6617042\`, tagged \`ozzyl-billing:public\`).
- **Rollback image:** \`ozzyl-billing:rollback-before-dark-modal-20261111\`, immutable previous-image SHA \`sha256:315c42c574963c80620708df2c847be9f4dfbd803686af71b16d4393ca7a2b64\`.
- **QA:** Latest-main integrated isolated PostgreSQL migration/permissions PASS, TypeScript/build PASS, stock guard 8/8, operations 18/18 and Playwright batch 25 (all-page Dark/Light plus new Product Label Portal Modal Desktop/Mobile) PASS. On the same source, printed label preview remains white with dark ink. No bill/payment submitted.
- **Fresh pre-release backup:** 2026-11-11T04:15:06Z encrypted R2, download/checksum, independent PostgreSQL/media restore PASS. Only the \`app\` service was recreated; PostgreSQL and Tunnel stayed running.
- **Post-release checks:** Docker app healthy, \`/api/ready\` HTTP 200, public-config HTTP 200. Served CSS SHA-256 identical to tested built CSS. Production schema ledger remained **35 migrations through 039**; Shops/Invoices/Invoice Payments/Catalog Products stayed **4/12/12/7**; checked FORCE RLS **10/10**.
- **Fresh post-release backup:** 2026-11-11T04:18:04Z encrypted R2, download/checksum, PostgreSQL restore and media restore all PASS.
- **Rollback:** Retag \`ozzyl-billing:rollback-before-dark-modal-20261111\` to \`ozzyl-billing:public\`; recreate **app only** with the same three existing Compose overlay files and \`--no-deps --no-build --force-recreate\`; verify local readiness, current schema and counts. Do not roll back data.
- **Remaining UAT boundary:** Physical printer output, physical USB scanner and real mobile camera access were *not* certified. The deployed Billing Counter currently has barcode/HID input but no camera \`getUserMedia\` flow in this source; do not describe it as camera-scanning capable.
