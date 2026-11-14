# Ozzyl Billing — Barcode 080: production-scoped release candidate & safety disposition

Date: **14 November 2026**. Status: **CODE/QA READY — PRODUCTION HOLD**.

## Authority and separation
- Integrated GitHub `main`: `622bd2ad8b6c367433e6d14490ef685fddf5d04a`. The barcode implementation is fully merged there.
- Actual active production checkout source was `2dc80f8032ec42bec2e6417f6e1a6dc458ac1890`, with **61** historical migration entries (through `065_g11_coupon_financial_ledger.sql`). The running production app source is not equivalent to GitHub `main`.
- The observed divergence was **21 live-only and 119 main-only commits**. Never deploy the entire current `main` into this installation as a barcode hotfix; it would simultaneously activate unreleased/uncertified functionality.
- A separate isolated worktree `/data/pos/ozzyl-barcode-only-production-candidate-20261114` and branch `release/barcode-only-20261114` were created at the live source `2dc80f8`; the barcode commit `622bd2a` was cherry-picked, with only a local QA harness conflict resolved. The restricted Auth test-login setup was reused from upstream `6810bb3`. No active production source checkout was edited.

## Behavior in this barcode-only candidate
Existing Ozzyl internal product ID/Code 128/QR remain permanent. Owner may attach up to five check-digit-valid EAN-8, EAN-13, UPC-A or GTIN-14 manufacturer codes to an item. One alias is unique per shop; tenants may independently stock the same manufacturer product. Scanner API requires an authorized shop/active product. Web USB HID and Android native scanner normalize codes, while label vector/PDF engines support Code 128, QR and the EAN/UPC symbologies. Print jobs never post stock. Per-device shop-scoped named presets, 203/300-DPI rendering and a one-label calibration print were added.

GPLv3 NexoPOS code was **not copied**; only comparable workflow requirements were implemented independently.

## Verification on the exact isolated release candidate
- Fastify + React TypeScript typecheck **PASS** and production build **PASS**.
- Focused barcode/label/GTIN/preset unit suite **21/21 PASS**.
- Real restricted-Auth PostgreSQL 18 synthetic Owner/Cashier/stock/alias/sales/replay test **PASS**.
- Fresh disposable migration **62 applied**, second identical run **0 applied / 62 skipped**, isolated database restore **PASS**.
- Desktop + mobile browser barcode-render/scan/batch-label/checkout journey **5/5 PASS**; EAN/UPC and internal Code 128/QR decoded from rendered 203/300-DPI images.
- Operations regression **18/18 PASS**, production dependency audit previously found **0 high-severity vulnerabilities**.
- Current live Compose recipe uses the existing private Auth/Consent/Refund credential sources and schema-only Coupon overlay. Read-only comparison: **21/21 environment keys exactly match** running app, **0 drift**, original Coupon ledger PRESENT while Management and Posting remain OFF.
- Dedicated Android QA APK from this candidate: **versionCode 6**, **versionName 1.2.3-qa.20261114**, **29,764,216 bytes**, SHA-256 `b6525a1bad01ce6d3583ddd65163022f3aeeebcf6fedc9d7b15e489e58372caf`; local server path `android/app/build/outputs/apk/debug/app-debug.apk`. This is **debug-signed only**, NOT an official Play Store package.
- Android Java debug unit suite **PASS**. Emulator `emulator-5560`: six cookie/session, HTTPS, file-share, native-camera-layout and login UI checks **PASS**. Genuine isolated Fastify + PostgreSQL Android instrumentation **2/2 PASS**, 3 test invoices including the UI/Cashier flow, idempotency and tenant denial. QA-only Auth login roles were created with exactly one restricted inherited group and destroyed; post-run role/database leftover count **0/0**.

## Fresh authenticated offsite recovery (no live schema change)
Fresh AES-256-GCM R2 backup generated from the live database on **14 November 2026**, and actual private product media backed up in the same bounded window. The objects were downloaded independently; authenticated encrypted SHA-256 and PostgreSQL restore **PASS**, private media object byte restore **PASS**, **1** media object reconciled to **1** active metadata reference. The pair receipt status was `G11_PAIRED_R2_BACKUP_V2`. Encrypted database digest: `7c018389d07f8b054fbf81a2f4648ec74031afb3ae45f29a24473369cc19a415`; encrypted media digest: `63d47b5ab6a4f6803ab3dcac36fe438dd5f8d58adc249c3f7e47ed5dbf045297`. Backup archives retained, not deleted. Production app and DB remained unchanged.

**Real production-copy 080 rehearsal — PASS (2026-11-14):** Reused the existing isolated `scripts/verify-production-copy-auth064-preflight.mjs` (extended only to accept registered `080` and restore the existing Coupon NOLOGIN placeholder role). Against the **same freshly R2-verified encrypted production database archive**, the independent loopback-only PG18 restore passed. The **canonical migrator applied exactly one new 080** (61 → 62), next replay applied 0 / skipped 62, and **all 62 migration filenames and SHA-256 checksums matched** the source. Barcode alias table FORCE RLS and app SELECT/INSERT/DELETE without UPDATE were confirmed; zero artificial product aliases were created. **20 financial/stock/merchant fingerprint groups unchanged**, 7/7 integrity assertions zero issues, 23 prior Retail forced-RLS tables retained, 4 Consent/COGS forced-RLS retained, two-tenant isolation/identity/Dealer/cash-refund and media-reference digest verified. Production database and running Docker image were **not modified**. Receipt: `status=PASS`, `barcode080RestoredCopy.migrationAppliedOnRestoredProductionCopy=true`, `verifiedMigrationLedgerEntries=62`, `productionDatabaseMutated=false`. The paired private-media archive had already been independently recovered and matched to its one DB media reference by `backup-offsite.mjs`; this specific preflight rechecked the DB media reference digest, not media bytes.

## Physical hardware commissioning — NOT VERIFIED
The server's USB inventory has no receipt/label printer or connected customer smartphone; `lpstat` is unavailable. No merchant-verified actual printer/scanner print/scan has occurred. Emulator tests and Chromium barcode decoding do not certify any printer driver, thermal media, cutter, scanner or physical Android camera.

For the owner's actual merchant environment:
1. In the Owner product catalog, save a real product with one internal Ozzyl code and, separately, one actual valid manufacturer EAN/UPC code from its packaging.
2. In **Barcode / Label Print**, select the exact paper (start with **38 × 25 mm**) and actual printer DPI; print a single Code 128 calibration label at **100% / Actual Size** (no fit-to-page). Check visible quiet zones and full barcode width.
3. Scan the physical label **at least three times** with the shop's USB HID scanner, then at least three times using the Android camera. Each scan must resolve to the same authorized shop/product and increment quantity correctly. Make sure focused customer fields are not hijacked.
4. Repeat with the selected EAN-13/UPC-A manufacturer label and alternate label width (**50 × 30 mm**); verify printed product text, **Tk** amount, barcode check digit and scan result. Test with real printer media and driver settings.
5. Repeat in a second synthetic/authorized shop with the same manufacturer code linked to its own product; ensure that no cross-shop product or private data can be returned. Preserve printer model, DPI, driver/firmware version and photo/scanner evidence. Any failure => HOLD and profile/code correction, not forced barcode shrinking.

## Mandatory production-release gates (all must PASS)
1. Retest the **exact reviewed barcode-only candidate SHA**; no unrelated `main` modules, no extra schema/secret writes.
2. **PASS:** Independently restored the fresh real production encrypted R2 snapshot in disposable PG18; canonical 61→62 migration and zero-apply replay, checksum ledger, FORCE RLS, least privileges, two-tenant isolation and unchanged historical financial/stock fingerprints verified. No ad-hoc live SQL.
3. Receive the physical **printer + scanner + native Android** UAT evidence above, and explicit merchant release readiness.
4. Validate the production Compose combination against existing running app environment without exposing secrets; re-run fresh paired R2 DB+media backup/restore if stale.
5. Apply only reviewed migration 080, keep 065 Coupon ledger schema and Management/Posting OFF. Build and replace **app only**, never blindly recreate PostgreSQL/tunnel/media. Perform local health, public origin, signup, tenant isolation, barcode, receipt and rollback smoke.
6. Roll back the app image if necessary; **do not** remove migration 080 or mutate historical product/financial rows. The pre-barcode app must ignore the additional table.

**Decision:** Production-copy 080 migration rehearsal **PASS**. Do not perform live 080 migration/app rollout without the **still-missing merchant physical printer/scanner/Android-device acceptance** and exact-release rollout checks. This is an explicit hardware acceptance HOLD, not a claim of software implementation failure. No live deployment has been executed.
