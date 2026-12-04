# POS V11 — Core Workflow, Offline Safety & Hardware Gate (2026-12-04)

Status: **targeted contract acceptance**, not full merchant/device end-to-end certification. Reuses original Fastify/PostgreSQL and React/Capacitor code.

## V11-05 — Workflow regression evidence
Existing tests exercised (no production writes, no new receipt/payment/stock implementation):
- `node --import tsx --test tests/agent14-foundation.test.ts tests/tracked-checkout-state.test.ts tests/g16-receipt-draft.test.ts tests/retail-refunds.test.ts` — **34 PASS, 1 SKIP** (isolated refund PostgreSQL case skipped without its explicitly authorized environment). Covers cash/credit split, due/delivery independence, original stock/amount/receipt, refund idempotency, cashier permission, GRN and offline status.
- `node --import tsx --test tests/g16-finance-origin.test.ts tests/serial-physical-pack-persistence.test.ts tests/g16-historical-procurement.test.ts tests/ri06-verified-gross-margin.test.ts` — **38 PASS** (finance location, GRN/serial trusted writer, historical procurement, margin NULL/UNKNOWN).
- Separate PG18 verified 7/7 Focus+Storefront owner/tenant/audit on 237 migrations. This does NOT cover a full end-to-end merchant cash-close/complete payment/reconciliation/void/return with production-like devices and hardware.
- Owner financial values, immutable historical receipts, actual real stock and producer/consumer RLS should remain one canonical writer. Do not declare `V11-05 COMPLETE` until a connected PG18 flow includes an invoice, tender, stock reservation/movement, return, expense, shift close, reporting/CSV and two-tenant verification.

## V11-07 — Existing safe G15 offline draft, not offline completed sale
- Canonical reused `web/commerce/G15ConnectedOfflinePanel.tsx`, `g15-offline-store.ts`, `g15-draft-sync.ts`, `shared/g15-offline-draft.ts`, G12 durable held carts; gated by default OFF flags. No new offline service or second cashier billing engine.
- `node --import tsx --test tests/g15-offline-sync.test.ts tests/g15-offline-concurrency.test.ts tests/g15-recovery-finish.test.ts` — **38/38 PASS**; `node --import tsx --test tests/agent06-held-cart-repository-mock.test.ts tests/agent06-held-cart-routes-mock.test.ts` — **21/21 PASS**.
- Successful reconnection may create a **server Hold/Draft** after explicit operator review, never a posted invoice, paid receipt, stock movement or bank settlement. Unknown server outcome retains original UUID and requires safe reconciliation. Cross-shop/cross-actor privacy, stale stock, price changes, duplicate/ambiguous scanner/units are blocked.
- **Missing for genuine offline completed-sale support**: security-reviewed encrypted local financial intent custody with device keys, session/role revocation model, exact server-authoritative pricing/tax/discount/physical stock + idempotent posting, unknown commit recovery for actual bill, conflict resolution (stock depleted, reserved goods, price change), official invoice sequence from server only, physical Android offline/process-kill UAT and loss/theft/backup policy. Do **not** turn on a financial offline queue using localStorage or unencrypted IndexedDB. Existing [G15 O1 threat model](G15-O1-OFFLINE-PRIVACY-THREAT-MODEL-20261111-BN.md) and [O2 proposed command contract](G15-O2-PENDING-COMMAND-SYNC-RECOVERY-CONTRACT-20261111-BN.md) are authorities; no duplicate ADR.

## V11-06 — Physical-device acceptance matrix
Reused existing tests: barcode/camera/Android policy **18/18 PASS**, receipt/cutter/BLE transport simulation **6/6 PASS**; none demonstrates a physical printer or scanner worked at a real merchant.

| Device/flow | Owner-led real device action | Required evidence |
| --- | --- | --- |
| Web USB/HID scanner | Scan barcode/QR into catalog and cashier page; verify wrong-shop and repeated scan denied | Actual device model, browser version, lookup and qty |
| Native Android camera | Scan EAN/QR with real Android; toggle offline, relaunch and switch shop/actor | APK version, OS, focus and privacy |
| USB ESC/POS 58/80mm | Print original/reprint and cutter OFF/FULL/PARTIAL where hardware supports | Size/legibility, feed, no double cut |
| Bluetooth LE / Classic | Pair once, disconnect/reconnect, print large receipt and simulate failed packet | Exact retry recovery, bytes not duplicated |
| Invoice A4/A5/POS | Reprint posted invoice, customer due/discount/refund snapshots | Server ID/amount unchanged |
| Cashier/Owner branch RLS | Switch tenant, cashier revoked, expired shop, offline | No leaked customer/stock/billing |
| Android release | Build/sign under existing package `com.ozzyl.billing`, verify WebView local bundled assets | Signed AAB/APK, install/update/rollback evidence |

No physical device, signed AAB/Play release, bank integration or regulated VAT certification was performed here. Keep these tickets OPEN.

## Release distinction — Historical state corrected
The original early-December snapshot recorded a healthy image `ozzyl-billing:v11-04-a71beaf-20261204` and `251_shop_business_focus.sql` **pending**. That status is **historical, not current**. An authorized canonical Compose `migrate` service subsequently applied 251 and the Business Type image went live, then the V11-01 Owner Settings tenant isolation image went live.

**Current verified 2026-12-04:** `ozzyl-billing:v11-01-settings-0f01bfe-20261204` healthy; **237/237 exact ledger**, 0 pending; unchanged PostgreSQL container and live public Storefront 2/2 products. See [V11-04 live release](POS-V11-04-SERVER-SYNC-LIVE-RELEASE-20261204-BN.md) and [V11-01 Settings release](POS-V11-01-SETTINGS-TENANT-SWITCH-LIVE-RELEASE-20261204-BN.md).

V11-05 Buyer→Owner→Invoice→Handover→Return connected PostgreSQL 18 evidence is [here](POS-V11-05-CONNECTED-ORDER-RETURN-PG18-ACCEPTANCE-20261204-BN.md); **6/6 PASS** on the synthetic isolated instance. This does not prove all merchant cash-close/GRN, true offline completed billing, physical peripherals, GL, provider payments or regulated VAT readiness.
