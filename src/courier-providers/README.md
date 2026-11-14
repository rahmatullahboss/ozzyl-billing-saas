# Ozzyl Merchant Courier Adapter Library

**Provider adapters are reusable software, NOT shared courier accounts.**

Current implementation:

- `contracts.ts`: typed request, response and adapter contract
- `steadfast.ts`: stateless Steadfast API client, phone/COD conversion, status lookup and tracking link
- `pathao.ts`: independent Pathao OAuth + booking and known-consignment read-only status adapter; supports Pathao auto-address detection without guessing city/zone
- `../storefront-courier.ts`: merchant-scoped orchestration, AES-256-GCM credential storage, invoice/stock state checks, claim/reconciliation
- `../storefront-courier-routes.ts`: owner-authenticated `/api/shops/:shopId/storefront/courier` settings and shipment management
- `../../web/StorefrontIntegrations.tsx`: each merchant's self-service courier configuration

## Strict account ownership rule

1. **Each merchant supplies their OWN credentials** from their own Steadfast or Pathao account under **Online Store → আমার দোকানের Courier & Custom Domain**. There is no Ozzyl central courier account or environment-wide provider API key.
2. `shop_courier_settings` is keyed by `shop_id` and uses PostgreSQL FORCE RLS; the authenticated actor must be that shop's OWNER. The provider adapter is passed only credentials retrieved from that shop through a scoped transaction.
3. Credentials are stored encrypted (AES-256-GCM with shop ID authenticated as AAD) and never returned by GET settings, shipment APIs, receipts, log fields, or public storefront. Rotating Merchant B's keys cannot rewrite Merchant A's keys.
4. A service-level `OZZYL_COURIER_CREDENTIAL_KEY_B64` is solely the *encryption-at-rest master key*. It does NOT represent an Ozzyl, Steadfast or Pathao account and is never used to book a parcel.
5. Storefront enabled does not imply courier enabled. A merchant must explicitly configure both credentials and switch `autoBook` ON; the default is OFF. If disabled/unconfigured, the order still follows the canonical POS COD workflow **without any courier API call**.
6. Booking is unique by `shop_id` + `invoice_id` and never re-sent on ambiguous timeout. Provider reconciliation is read-only and terminal cancellation/return requires owner review.

## Extending this library

The shared adapter contract is generic and does not store OAuth sessions or provider credentials. `shop_courier_settings` selects exactly one active merchant provider; it preserves Steadfast keys when switching to Pathao. Each shop's own `shop_pathao_settings` contains encrypted Pathao client ID/secret, merchant login/password, Store ID and SANDBOX/PRODUCTION mode. Pathao's 23 July 2025 auto-address feature omits City/Zone/Area IDs when a complete street/upazila/district address is supplied. **No default or assumed item weight**: the owner must enter the actual 0.50–10 kg packed weight when accepting a Pathao order, otherwise the canonical transaction rejects without booking. Pathao live bookings require an explicit operator release flag `OZZYL_PATHAO_LIVE_BOOKING_ENABLED=true`; default is OFF. Sandbox results are shown as TEST, never mistaken for real courier parcels. A timed-out Pathao create_order cannot be safely re-checked by merchant reference through the documented get-info API, so it stays RECONCILE_REQUIRED until manually verified, and will never be blindly retried. Confirmed Pathao consignment status is read-only and does NOT mark any POS invoice paid/delivered. Do not import Scalius' central-hub provider account or duplicate its multi-vendor ledger.

## QA

- `node --import tsx scripts/verify-storefront-disposable-qa.ts`: migrated isolated PG18, tested independent merchant A/B credentials on actual mocked outbound request headers, no cross-shop settings/shipments, default-OFF no auto-book, encrypted envelope separation, stock/idempotency/reconciliation, no real provider call
- `node --import tsx --test tests/storefront-courier-domain-policy.test.ts`: authenticated tenant-bound credential encryption, currency, phone, host policy
- `node --import tsx --test tests/pathao-courier-policy.test.ts`: merchant OAuth, full address and actual weight, sandbox mode, live booking release guard, no duplicate retry
- Feature PG18 integration also verifies two independent merchant providers, Pathao consignment status without finance mutation, and SANDBOX evidence in the shipment table
- `npm run typecheck`

**Release caveat:** this source is a separate A00 review/task branch, NOT merged into main. Migration numbers 082–085 are a proposal awaiting A00's explicit reservation; no live SQL or courier account has been activated. Real merchant booking and domain activation require A00 source, operator credentials, production-matched recovery and real-account/edge UAT.

## 2026-11-13 review: store verification and account-rotation guard

- Merchant Pathao pickup Store ID can be checked through the **owner-only**, rate-limited `POST /api/shops/:shopId/storefront/courier/pathao/verify` route. Backend reads only that shop's encrypted Pathao keys, issues an ephemeral token for the saved SANDBOX/PRODUCTION environment and calls `GET /aladdin/api/v1/stores`. Only an exact **active** Store ID match reports `storeVerified=true`; no store addresses, tokens, passwords or account list are returned. It never books shipments, marks POS invoices delivered or touches money.
- Pathao settings replacement takes the same shop courier-settings row lock as dispatch queueing. A Pathao credential change refuses pending `READY`, `DISPATCHING` or `RECONCILE_REQUIRED` Pathao shipments with `409 COURIER_UNRESOLVED_SHIPMENTS`. Courier-provider switching or Steadfast credential rotation also refuses pending/unknown shipments from either provider. Turning auto-book OFF without changing credentials is still supported.
- The UI provides **Pathao Store ID যাচাই করুন** after merchant self-configuration; this is a read-only check, **not** production approval and not proof that a real parcel has been booked. No live courier API requests were issued during automated tests.
- Historical note: the incompatible experimental `069_storefront_merchant_pathao.sql` must NEVER be replayed. The reviewed PR #27's formerly numbered `069_merchant_pathao_courier.sql` and `070_courier_environment_evidence.sql` are now **proposed, unapplied** `084_merchant_pathao_courier.sql` and `085_courier_environment_evidence.sql`. The full courier/domain candidate sequence is 082–085, following the immutable A00 081 Smart Pack migration. A00 must explicitly approve this namespace before combining or releasing it.
- Focused QA: isolated PostgreSQL 18 migration 65/65 and real Fastify request integration 5/5; Pathao/security unit 11/11; typecheck, build, browser responsive 2/2, Ops 18/18 PASS. Does **not** certify physical merchant provider UAT, production secrets, production migration or restore.
