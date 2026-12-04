# Ozzyl POS V11 — P0 Activation & Business Setup Evidence
Date: 2026-12-04. Module owner: V11-01 discovery / V11-04 owner-facing onboarding guide. Source baseline GitHub Main `a7c3b6d9b670d786039f37d3d6f9d740a52ec4e8`.

## Canonical reuse map
| Need | Existing authority | State |
|---|---|---|
| Merchant onboarding facts | `src/retail/onboarding-routes.ts` + `web/retail/ShopOnboardingChecklist.tsx` | Owner-only; three core facts (profile, product, first bill). Cashier optional, printer manual |
| Shop capability control | `CommerceCapabilitiesSettings.tsx`, `shared/commerce-capability-policy.ts` | OWNER, audited optimistic version and reason. Deployment flag + schema + shop opt-in + auth separate |
| Backend capability enforcement | `src/commerce-shop-capability-authority.ts` | Server-side tenant capability gate; SMS always blocked until independent provider readiness |
| Catalog and unit configuration | `web/StoreTools.tsx`, `web/retail/ProductVariantManager.tsx` | Reuse; no new product/stock tables |
| Online catalog publishing | `web/OnlineStoreSettings.tsx`, `src/storefront-routes.ts` | Current source, Owner-controlled with explicit publishing and live read parity |
| Mobile scanner/printer | `web/NativeCameraScanner.tsx`, `web/native-usb-printer.ts`, `web/bluetooth-printer.ts` | Existing Web+Android adapters, physical UAT separate |

## V11-04 — First usable slice
- `web/retail/BusinessSetupGuide.tsx` appears in existing Owner Account Settings, not checkout. Recommends existing routes for Retail/Grocery/Wholesale/Pharmacy/Electronics/Online and reuses existing navigation from `web/main.tsx` (for medicines, selects the existing Medicine Master tab).
- Choice is stored **only in the current browser/device**, scoped by shop ID. No business-category table or new API, no authorization or capability mutation, no automatic product publish, no secret. The UI explicitly states this restriction. Cashier sees no guide.
- These recommendations are not a backend synced Business Profile Preset, live feature activation or guarantee that an optional module is available. Completing V11-04 still requires owner-approved cross-device persistence and end-to-end activation matrix; do not create a parallel settings DB or bypass existing `CommerceCapabilitiesSettings`.
- Browser QA 390px: owner focus selection, per-shop storage isolation, reload, existing route navigation, cashier denied display and **zero API writes**. Focused `tests/business-setup-guidance.test.ts` guards all six groups.

## V11-01 — Feature activation matrix
Five existing capabilities are sector-neutral and server-authoritative; the business focus choice above **does not** enable them.

| Existing ID | Server rollout flag | Web rollout flag | Additional gate |
|---|---|---|---|
| INSTALLMENTS | OZZYL_SHOWROOM_EMI_ENABLED | VITE_SHOWROOM_EMI_ENABLED | shop opt-in + schema/auth/finance |
| SERIAL_TRACKING | OZZYL_ELECTRONICS_SERIAL_ENABLED (literal `1`) | VITE_ELECTRONICS_SERIAL_ENABLED | shop opt-in + stock and writer evidence |
| WARRANTY | none | none | shop opt-in + auth/invoice evidence |
| DIGITAL_INVOICE | OZZYL_CUSTOMER_INVOICE_ENABLED | VITE_CUSTOMER_INVOICE_ENABLED | shop opt-in + private link policy |
| TRANSACTIONAL_SMS | OZZYL_POS_SMS_OUTBOX_ENABLED | VITE_POS_SMS_ADMIN_UI_ENABLED | provider/sender/consent independent proof; currently disallowed by server authority |

Real setup must be validated per merchant, role, server flag, schema and device. A UI toggle is not actual capability. Legacy VITE flags use the exact expected string and should not be auto-converted.

## Focused QA evidence
- `npm run typecheck`: PASS.
- `node --import tsx --test tests/business-setup-guidance.test.ts`: 1/1 PASS.
- `npx playwright test --config browser-tests/business-onboarding.mock.config.ts`: 1/1 PASS (synthetic owner/cashier/mobile, no writes).
- `node --import tsx --test tests/commerce-capability-policy.test.ts tests/barcode-capture.test.ts tests/native-camera-scan.test.ts tests/mobile-release-preflight.test.mjs`: 18/18 PASS.
- `node --import tsx --test tests/receipt-cut.test.ts`: 6/6 PASS (software simulation, not physical device).
- `npx vite build`: PASS. Bundling chunk warning pre-existing; user requested no arbitrary KB target.
- Earlier V11-03 dashboard/reports/settings targeted case passed in a fresh isolated Chrome/Vite port (1/1); broad prior run was interrupted and was **not** counted as PASS. This separate setup guide did not change UI V2 report logic. Production UI V2 image observed running healthy and `/api/ready` 200 before this change.

## Unfinished
V11-01 per-tenant authenticated activation/UAT, V11-04 server-synced owner business profiles, V11-05 complete cash/credit/return/stock business regression, V11-06 physical printer/scanner/Android field matrix, V11-07 safe offline committed-sale contract and implementation, and P1/P2/P3 items. No evidence here establishes their completion. Existing owners and module guards must be reused.

## Live release of this limited first slice
- Runtime source `a71beafddd7ac34dc9e98c300dfcd1e6c8256534` deployed as App-only image on 2026-12-04. No migration executed; existing DB and service overlays preserved. Readiness/health PASS, public Storefront 2/2 PASS; new Guide text verified inside deployed Web bundle.
- [Exact release receipt](POS-V11-04-LIVE-RELEASE-20261204-BN.md). Authenticated owner UAT and physical hardware UAT remain explicitly unverified.

Do not claim that this first slice finishes the 17-task master roadmap.
