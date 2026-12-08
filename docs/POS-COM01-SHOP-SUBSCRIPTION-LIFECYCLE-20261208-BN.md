# COM-01 — Owner Subscription Lifecycle Read (8 December 2026)

## Delivery and boundaries
Extends the existing **Account Settings → Subscription** using the canonical `shops` trial/expiry flags and *previously approved* `saas_subscription_entitlement_activations` evidence. This is **read-only** and is not an auto-renewal, plan change, charge confirmation or payment gateway.

- Forward-only SQL289 creates `platform_owner_subscription_lifecycle(actor, signed-session-hash, shop)`, a `SECURITY DEFINER` read-only function. Reuses the canonical locking authenticated Owner session/verified email/active membership guard in SQL282. The generic POS login cannot invoke this function. The dedicated Auth Control credential can execute this function but not access the original entitlement tables directly.
- Status is derived at database `clock_timestamp()` from `shops.subscription_mode`, `subscription_kind`, `active_until` and `subscription_disabled_at`. No invented grace period: `TRIAL_ACTIVE/TRIAL_EXPIRED/MANAGED_ACTIVE/MANAGED_EXPIRED/ONGOING/DISABLED`.
- The most recent canonical Owner-approved entitlement activation (if any) is shown **as a historical record**. It is not equated to a new unpaid Plan Request or assumed to represent current PSP settlement status.
- `GET /api/shops/:shopId/subscription-lifecycle` checks `requireShop(...,true)` before an independent Auth Control restricted SQL session recheck. No-cache result includes exact expiry/remaining days, date of last approved activation if present and explicit flags `autoRenewalEnabled:false`, `providerPaymentVerified:false`, `accessOrExpiryChanged:false`, `pendingRequestDoesNotChangeSubscription:true`.
- Owner's Subscription section shows this read-only status next to existing `SubscriptionNotice` and existing unpaid plan choice. Cashier cannot read approval lineage. No new bank credentials/finance or subscription writers, no customer/contact PII, no emails beyond existing status.

## Isolated QA
- Real isolated PostgreSQL 18 **275 canonical migrations apply + replay PASS** (including GL-05AZ SQL288), SQL288 function privilege app denied/control accepted, Owner/cashier/foreign-shop/wrong session, Trial active/expired, Ongoing/Disabled classification and zero SaaS receipts/activation/plan request records. Authenticated Fastify GET 401/403/200, cache-control no-store, revoked cookie 401. PASS.
- TypeScript PASS, Chromium 360px **3/3 PASS**: trial and unpaid notice, expired+historic activation, revoked/forged payment source fail closed.
- G07/G08/G15-enabled Vite and API build PASS.
- Existing `platform_settings.trial_days` default is **15 for new registrations**; legacy shops may retain their original trial term. This feature does not change it, does not overwrite existing activation and never extends expiry.

## Next required independent workflows
- Owner-approved publication of actual package price/version/feature entitlements (not sample values); consented merchant payment contract/verified PSP or independently certified SaaS manual source; receipt-to-immutable subscription extension, idempotent renewal and approved downgrade/grace rules. No auto-charge or commissions until verified inputs exist.
