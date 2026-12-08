# OFF-01 — Shop-scoped G15 Offline Draft Opt-in
**Date:** 2026-12-08
**Feature state:** LIVE owner-configurable G15 draft-only infrastructure; per-shop default OFF. No offline financial sale or cash collection.

## Reuses instead of duplicates
- Existing G15 IndexedDB ID-and-quantity-only local draft and explicit G12 server Hold flow; same Web and Capacitor client, no separate checkout backend.
- Existing authenticated `requireShop`, restricted Auth Control PostgreSQL login, live HttpOnly session, canonical G12 protected transaction and ordinary Owner Settings.
- Existing G07/G08 inventory policy remains system-wide. No future product prices may be cached locally.

## Implementation
- Additive SQL285: per-shop `shop_g15_draft_preferences` default OFF; immutable append-only `shop_g15_draft_preference_events` audit. Restricted Auth Control SQL functions re-lock live cookie session, email-verified user, nonrevoked active membership, active subscription and current shop with `FOR SHARE`. Cashier may read, **only Owner** can enable/disable. CAS `expectedVersion`, per-shop advisory serialization and stable request key give exact replay and changed-key conflict. No direct app/auth writer table DML.
- GET/POST `/api/shops/:shopId/g15-offline-draft-setting` uses existing session and independent Auth Control role; POST 12/hour, fail-closed on unauthorized, unavailable deployment, invalid input or stale version. Response exposes explicit `draftOnly:true`, `offlineFinancialPosting:false`, `automaticSync:false`.
- Owner Settings has a compact toggle with exact-key retry. Toggle cannot be used unless both **server-only** `OZZYL_G12_HOLD_ENABLED=true` and `OZZYL_G15_OFFLINE_ENABLED=true` have been individually admitted. Without these flags, only disabled explanation is shown.
- Cashier billing UI uses a live-authenticated GET to check shop opt-in and must see `enabled:true` **and** server deployment readiness. G15 item-only draft mode is mounted only for the current actor/shop. Returning online rechecks the server; online owner permission revocation hides it. If a verified panel was already open, airplane mode leaves non-PII local draft handling accessible, never a financial or automatic sync.
- G12 read-only `reconnect-products` route additionally requires the same shop authorization; 403 before product SQL lookup when disabled. G12 Hold `POST` remains protected by original G12 auth/revision/POST idempotency. No new financial sale endpoint, no bypass of price/stock/server quote; actual Bill remains separate online action.

## QA evidence
- Real isolated PostgreSQL18 fresh/replay **271 canonical migrations PASS**.
- Role/transaction checks: app/Control direct table DML denied, live session lock, Owner/Cashier separation, cross-shop unauthorized, revoked cookie, version CAS, exact-key replay, conflicting-body refusal, immutable audit. PASS.
- Real authenticated Fastify GET/POST 401/403, Owner enable and retry, stale version 409, forged field 422, revoked session 401. G15 product reconnect **403 without shop opt-in**, then read-only 200 after opt-in. G12 server-held **DRAFT_ONLY** POST 201 and exact same-body UUID retry 200, no duplicate Hold. No invoice/payment rows created.
- React Chromium 360px **5/5 PASS** including uncertain network response retry, OFF deployment disabled, forged policy fail closed, airplane mode support, online revocation and user-visible no-sale notice.
- Existing G15 core concurrency/recovery **41/41 PASS**, IndexedDB Chromium **6/6 PASS**, React account-switch/PII memory isolation **7/7 PASS**; TypeScript and G07/G08-enabled Web/API build PASS.

## Deliberate limits
This is **OFF-01 Phase A: nonfinancial local draft / reviewed Hold**. It does not claim full offline cash sale. Missing for Phase B: independently approved permitted cash SKU scope, signed pricing/authorization snapshot, durable encrypted money outbox, canonical exactly-once invoice+payment+stock commit, crash/restart/revocation/cross-device stock race handling, refund/credit restrictions, real Android/printer merchant acceptance. Never print a paid receipt from G15 local draft or treat an unverified device cash record as a posted invoice.

## Production Release — 8 December 2026
- Main feature SHA: `c30a1cd808a6bc6fcbfe0c0f3245bfa2c0c0389f`; additional real G12 Hold idempotency QA Main SHA: `3f631b59a8306d7c8d23ae3fbb28c9a14ed33ca1`. Scoped release scripts/build commit `c4088e769a9160ee64bf5420bcec341fe2a5fd75` on `release/off01-g15-shop-optin-20261208`.
- Previous healthy GL05AV read-only image `ozzyl-billing:gl05av-owner-ap-review-20261208` preserved as base. Running image `ozzyl-billing:off01-g15-shop-optin-20261208` **Healthy**. Preflight compared **74 previous Compose overlays**; only app/migrator image and the two explicitly admitted nonfinancial flags `OZZYL_G12_HOLD_ENABLED=true` and `OZZYL_G15_OFFLINE_ENABLED=true` were changed. Other runtime values, GL05AV report, COM01, COM02, G07/G08 ALL_SHOPS and PostgreSQL container remain unchanged.
- Forward-only SQL285 canonical migrator applied after fresh paired DB+private-media recovery marker check; migration ledger **270→271**, exact file checksum verified. Shop settings and audit tables have FORCE RLS; generic POS app and restricted Auth Control login cannot update rows directly.
- Live G12 Held Cart nonfinancial endpoint and G15 opt-in infrastructure are available. All shops default **OFF**; Owner must enable in Account Settings. Cashier cannot change setting. App/Dealer private routes unauthorized 401; public Dealer application still OFF; public pricing UNCONFIGURED.
- Real isolated PostgreSQL18 **271 apply/replay PASS**, Owner/Cashier/revoked session/cross-shop/CAS/request retry/immutable audit PASS; real authenticated Fastify Hold create HTTP201, exact UUID retry HTTP200, no invoice/payment entries. Chromium 360px **5/5 PASS**, G15 IndexedDB **6/6 PASS**, React state isolation **7/7 PASS**, G15 unit/concurrency/recovery **41/41 PASS**, TypeScript and Web/API build with G07/G08 PASS.
- Live Storefront 2/2 published-product parity PASS. Production after release: **0** `shop_g15_draft_preferences`, **0** G15 audit events and **0** G12 held carts; 0 Dealer, public Dealer applications, published plan price versions or SaaS manual receipts. No synthetic transaction introduced. **Production authenticated Owner browser UAT still pending** until a real shop Owner opts in and verifies their own device.
- Remaining OFF01 Phase B is real offline **cash sale posting** with signed permissible SKU/price authority, durable encrypted money outbox, exactly-once transaction + stock/cash/audit, conflict reconciliation and physically tested Android/printer behavior. Nothing in this Phase A creates or prints a paid invoice offline.
