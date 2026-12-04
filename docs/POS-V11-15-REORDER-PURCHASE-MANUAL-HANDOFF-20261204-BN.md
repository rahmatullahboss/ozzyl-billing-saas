# POS V11-15 — Owner Reorder → Existing Purchase Draft Manual Review

**Date:** 2026-12-04 · **Base Main:** `fb8a31c768b99aaf659a4f046c3b83bbddebaf51` · **Owner scope:** Reuse the live read-only Product Intelligence advice and canonical Purchase UI; no automatic PO or financial/stock side effect.

## Exact implementation/reuse
- Reuses `web/retail/ProductIntelligencePanel.tsx`, `shared/product-intelligence-contract.ts` (`reorderForScenario`), `web/main.tsx`, `web/retail/SupplierPurchases.tsx`, and the existing owner-only Purchase routes in `src/retail/purchase-routes.ts`.
- New minimal shared `shared/reorder-purchase-handoff.ts` is a **pure ephemeral navigation contract**: exact current Shop ID, UUID product, name, unit, and suggested quantity calculated from verified physical movement evidence. No supplier ID, pack mapping, purchase cost, customer, invoice, payment or order ID is transmitted.
- If the recommended quantity is zero, history insufficient, units corrupt, shop/product invalid or quality unverified, the button is absent.
- Existing Owner Catalog → Product and margin insights → **Review in purchase draft** navigates to the **same** Suppliers & Purchases page. No second Purchase form/page/DB.
- Only exact **current active and tracked catalog product ID and matching sales unit** may be selected on load. Search is scoped to the current shop; mismatched product remains unselected with explicit warning. Old generic form defaults apply when no match (no source recommendation is injected).
- Regardless of match, supplier is **not** inferred and remains blank. In successful match, purchase pack name, packs, content-per-pack and unit cost are **blank** and required, so the Owner must verify them manually. The displayed suggested quantity is advisory, **not** a pack conversion, original supplier quote, confirmed PO or delivery promise. Only an explicit existing Owner form submit can create an existing server-side `DRAFT`; subsequent PO confirm, GRN and Payable remain separately authorized canonical workflows.
- This planning handoff is memory-only and is cleared when leaving Purchases (including browser Back/Forward navigation), on initial reauthentication or authority changes. No localStorage, URL parameter, offline queue, persisted supplier selection or silently posted transaction.
- Billing checkout design and its existing financial posting APIs unchanged. Shared Web + Capacitor Android React bundle; Android **internal QA** `versionCode 15`, `versionName 1.2.12-reorder-purchase-qa.20261204`; not a signed customer/Play release.

## Verified targeted QA
- `node --import tsx --test tests/reorder-purchase-handoff.test.ts`: **3/3 PASS**, exact PCS/KG base unit, positive only, no purchase authority, shop/product UUID/unknown-history/zero/inadmissible bounds.
- `node --import tsx --test tests/reorder-purchase-handoff.test.ts tests/ri02-product-intelligence.test.ts tests/ri02-product-intelligence-service.test.ts tests/i18n.test.ts`: **33/33 PASS**, no skipped.
- `npx playwright test --config browser-tests/admin-experience-v2.mock.config.ts -g 'Owner reorder advice opens canonical Purchase form'`: **1/1 PASS** at 390px: exact product match, wrong Product ID, wrong Unit, and Back/Forward navigation clearing prior intent; supplier/pack/cost not inferred, **zero API POST requests**.
- `npx playwright test --config browser-tests/ri02-product-intelligence.config.ts`: **1/1 PASS**; existing 30/60/90 window, scenario reset and viewport unchanged.
- `npm run typecheck`, `npm run mobile:android:sync`, `npm run mobile:android:release:preflight`, `git diff --check`: PASS.
- `ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk ./gradlew :app:assembleDebug --offline --no-daemon`: BUILD SUCCESSFUL; `aapt`: `com.ozzyl.billing` vCode **15**, minSdk24 targetSdk36; `apksigner`: v2 signature PASS, **debug signer**. Local QA artifact `android/app/build/outputs/apk/debug/app-debug.apk` SHA256: `8fff458d3b223632a9f6c119714823a752645ce95daea3becfdc16159f3d7cba`. Not published to customers.
- Prior current-schema isolated PG18 Supplier/GRN and physical cash tests **28/28 PASS** at current 237 migration source before this patch; no backend/DB modifications, so reuse that evidence and do not repeat an unrelated full PG recovery/migration suite.

## LIVE Web release — executed and verified
- **Released source SHA:** `139ffd1f009778a4513ced60efcec3dd805edabd` (GitHub Main at image build), new image `ozzyl-billing:v11-15-po-handoff-139ffd1-20261204`, exact OCI revision verified. Previous image `ozzyl-billing:v11-15-reorder-d54290f-20261204` retained for rollback.
- Reused existing guarded **image-only** release framework with `ops/releases/v11-15-po-handoff-139ffd1.image.yml` and `scripts/v11-15-po-handoff-image-only-release.mjs`; 14 existing live Compose overlays. No migration, environment, volume, PostgreSQL service or other service change.
- Verified prior to deploy: `node --import tsx scripts/v11-15-po-handoff-image-only-release.mjs --dry-run` → `V11_PO_HANDOFF_IMAGE_DRY_RUN_PASS`, only `services.app.image` differs, production App/PG Healthy, 237 immutable migration receipt hashes, source image revision match, previous image retained; encrypted DB+private media backup `FRESH_DB_MEDIA_RESTORE_MARKER` latest successful UTC 2026-12-04T04:18:18.237Z.
- Authorized command `OZZYL_V11_PO_HANDOFF_DEPLOY=YES node --import tsx scripts/v11-15-po-handoff-image-only-release.mjs --deploy` → **`V11_PO_HANDOFF_IMAGE_RELEASE_PASS`**. New app Healthy, PostgreSQL container ID unchanged, original Compose services and environment unchanged, anonymous owner-only route rejected 401, public storefront 2/2 products visible and disabled shop 404.
- **Independent post-deploy:** `docker inspect` shows image `ozzyl-billing:v11-15-po-handoff-139ffd1-20261204`, revision `139ffd1f009778a4513ced60efcec3dd805edabd`, **healthy**; `node --import tsx scripts/storefront-live-ledger-readonly.ts` → `SOURCE_LEDGER_MATCH`, 237/237 applied, zero mismatched/pending; `node scripts/v11-02-live-storefront-public-readonly.mjs` → `LIVE_STOREFRONT_PUBLIC_PARITY_PASS`; re-running `--deploy` → `V11_PO_HANDOFF_IMAGE_ALREADY_LIVE_PASS`, no extra restart.
- This proves Web release readiness, **not authenticated merchant UAT** of a real new PO. No live purchase, supplier payment, receiving or stock write was initiated for the release verification. Android version 15 is only the locally signed **debug QA** build and was not remotely installed or distributed.

## Remaining
- Actual supplier lead-time evidence, quotation comparison, cost validation, selected packaging/expiry/serial-specific GRN need merchant/physical proof.
- A *new* real supplier purchase requires manual confirmation and is deliberately **not** attempted in Production for this QA. No automatic procurement.
- Full V1.1 offline completed sales, fiscal VAT/GL, live payment integrations, hardware and production-signed Android remain separately OPEN.
