# OFF-01 — Shop-scoped G15 Offline Draft Opt-in
**Date:** 2026-12-08
**Feature state:** QA PASS. No offline financial sale or cash collection.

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
