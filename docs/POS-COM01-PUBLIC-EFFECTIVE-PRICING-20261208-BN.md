# COM-01 — Owner Published Subscription Prices on Public Landing (2026-12-08)

## Status: LIVE — scoped image deployed, SQL281 installed, Owner publication pending
- Extend existing COM-01 versioned subscription price catalogue. SQL281 adds read-only `platform_public_active_subscription_plans()` using the current PostgreSQL statement timestamp and only the latest effective full policy snapshot. It filters Disabled plans, never reveals future settings, admin IDs, audit reasons, policy request IDs or merchant records.
- Only generic app role can EXECUTE; direct SELECT/DML on private policy set table denied. This does NOT grant app the admin policy publisher.
- `GET /api/public/subscription-plans` returns strict `UNCONFIGURED` with no invented list until owner publishes, or `PUBLISHED` with current version, enabled plan names and exact integer-paisa rates, explicitly `paymentVerified:false`, `autoRenewalEnabled:false`.
- Existing `web/LandingPage.tsx` shows the exact published prices when a version is active, no misleading availability/payment claim. Future and unconfigured prices remain hidden. No signup/renewal, entitlement, checkout, finance or merchant access mutation.
- Real disposable PostgreSQL18 canonical 267 migrations apply/replay PASS; actual Fastify anonymous UNCONFIGURED/PUBLISHED and disabled filter PASS; ordinary app direct private table read denied. Browser 360px 2/2 PASS including no invented prices and exact ৳199.00/৳2100.00/৳1499.00 formatting. TypeScript PASS.
- No arbitrary default rates and no future policy bypass. This does not verify bKash/Nagad/bank settlement or activate billing on its own.

## Remaining external contract
Actual subscription plan selection → verified payment receipt → owner approved entitlement application remains separately incomplete. External PSP/API credentials, legal agreement and verified provider events cannot be fabricated. Public Dealer application requires approved privacy/consent and independent safe ingress; immutable earned/payout liability requires externally verified original settlement.

## Verified Production Release — 8 December 2026
- Main feature: `1bb280ce26bc7e3163479839269f58e70b6b53f5`. Exact COM02 Dealer Portal live-base image source: `f9e5c27c994bfcceaca006514f41ef22f9640684`; release operator scripts `77ba422a` in `release/com01-public-pricing-20261208`.
- Running image `ozzyl-billing:com01-public-pricing-20261208` **Healthy** with existing COM02 Portal, COM01 Pricing Admin and G07/G08 ALL_SHOPS; Compose diff from **69** previous overlays image-only. Previous settings, restricted credentials, PG container unchanged.
- Canonical SQL281 after paired encrypted DB/private-media recovery freshness checker **PASS**, migration count `266→267`, checksum verified and previous migrations untouched.
- Real live `GET /api/public/subscription-plans` HTTP200 returns `UNCONFIGURED`, `version:null`, `plans:[]`, `paymentVerified:false`, `autoRenewalEnabled:false`; no default price, no actual subscription pricing version yet. Anonymous Admin Settings/Dealer Memberships remain HTTP401. Dealer Portal stays enabled read-only, public Dealer application OFF.
- Production readback: **267 receipts, 0 published pricing policies, 0 Dealer records, 0 commission previews**; `ozzyl_app` can EXECUTE public read function but direct SELECT on private plan set table false. Storefront parity **2/2 published products visible PASS**.
- Exact previous live-source release QA: isolated real PG18 267 migrations apply/replay PASS, public UNCONFIGURED/PUBLISHED and disable-plan tests PASS, Chromium 360px 2/2 PASS, TS/build PASS.
- This is only public effective price display. Actual plan assignment, payment provider, recurring billing and entitlement require separate transactionally safe existing subscription integration and verified external evidence.
