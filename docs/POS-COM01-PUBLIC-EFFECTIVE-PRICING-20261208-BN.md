# COM-01 — Owner Published Subscription Prices on Public Landing (2026-12-08)

## Status: VERIFIED_LOCAL — release separately tracked
- Extend existing COM-01 versioned subscription price catalogue. SQL281 adds read-only `platform_public_active_subscription_plans()` using the current PostgreSQL statement timestamp and only the latest effective full policy snapshot. It filters Disabled plans, never reveals future settings, admin IDs, audit reasons, policy request IDs or merchant records.
- Only generic app role can EXECUTE; direct SELECT/DML on private policy set table denied. This does NOT grant app the admin policy publisher.
- `GET /api/public/subscription-plans` returns strict `UNCONFIGURED` with no invented list until owner publishes, or `PUBLISHED` with current version, enabled plan names and exact integer-paisa rates, explicitly `paymentVerified:false`, `autoRenewalEnabled:false`.
- Existing `web/LandingPage.tsx` shows the exact published prices when a version is active, no misleading availability/payment claim. Future and unconfigured prices remain hidden. No signup/renewal, entitlement, checkout, finance or merchant access mutation.
- Real disposable PostgreSQL18 canonical 267 migrations apply/replay PASS; actual Fastify anonymous UNCONFIGURED/PUBLISHED and disabled filter PASS; ordinary app direct private table read denied. Browser 360px 2/2 PASS including no invented prices and exact ৳199.00/৳2100.00/৳1499.00 formatting. TypeScript PASS.
- No arbitrary default rates and no future policy bypass. This does not verify bKash/Nagad/bank settlement or activate billing on its own.

## Remaining external contract
Actual subscription plan selection → verified payment receipt → owner approved entitlement application remains separately incomplete. External PSP/API credentials, legal agreement and verified provider events cannot be fabricated. Public Dealer application requires approved privacy/consent and independent safe ingress; immutable earned/payout liability requires externally verified original settlement.
