# COM-01 Renewal Evidence Reconciliation — 8 December 2026

**Status:** Finance-only read-only engineering verified. This is NOT a paid renewal, PSP-verified receipt, price publication or commission.

## Existing source reused
- Original immutable plan requests: shop, Plan ID, Plan Version, BDT minor-unit amount, intended months and request time. Requests remain REQUESTED_UNPAID.
- Original SaaS manual collection receipts, owner-approved charge certificates, historical activations and original refunds. No additional financial writer.
- Current Platform Admin session and independently enabled Finance membership. The same authenticated actor needs both permissions; the generic POS and Dealer roles cannot invoke this SQL reader.

## Implementation
- Forward-only SQL290 defines platform_admin_subscription_renewal_evidence, a read-only SECURITY DEFINER function callable only by restricted Auth Control. It locks the current Platform Admin signed session and requires an independently enabled Finance role.
- Bounded keyset pagination max 20, never exposing bank details, provider references, contacts or customer data.
- Per unpaid quote it provides counts of candidate original owner-reviewed receipts, unrefunded receipts, owner-approved charge certificates and historical activations matching shop, minor-unit amount and calendar-month term.
- These are **unbound candidates**, not proof of payment. Source matching never binds a particular plan request to a receipt, and cannot authorize renewal, merchant access, refund adjustments or commission.
- API GET /api/platform/subscription-renewal-evidence is no-store, 401 without authentication, 403 without Finance, 422 on invalid pagination. Responses always include sourceStatus OWNER_REVIEWED_INTERNAL_CANDIDATES_ONLY, linkedPaymentCount 0, providerVerified false, renewalApplied false and commissionAccrued false.
- Responsive read-only Finance section under existing Platform Subscription Dashboard. No Pay/Paid/Approve/Confirm action. A forged verified-source response fails closed.

## QA
- Real isolated PostgreSQL18 **276/276 canonical apply and no-op replay PASS**.
- Restricted role checks: ordinary POS/Dealer cannot execute; Auth Control role permitted. Live signed Platform Admin identity but without Finance denied. With separately enabled Finance, synthetic unmatched plan request listed with candidate counts zero. Finance revocation gave HTTP403, session revocation 401, anonymous 401, invalid query 422. No original collection, activation or earned commission rows created.
- TypeScript PASS, Chromium 360px **3/3 PASS**, G07/G08/G15-preserving production Web/API build PASS.

## Outstanding commercial dependencies
- No actual Owner-published price versions in production; target sample rates must not be presented as published.
- Immutable explicit request-to-verified-receipt binding, actual PSP/bank authenticity, renewal exactly-once posting, upgrade/downgrade and grandfather/grace policies, consented recurring payment, refund reversals remain separate work.
- Partner paid commission, payout, full offline cash sale, approved public Dealer registration and fiscal/physical-device acceptance remain OPEN. Never infer verified payment from matching candidate counts.

## Verified Production Release — 8 December 2026
- Source and UI Main commit `ee7c9928602ad34f64b4bf489c31d8c9bf65efe4`; operator release/rollback scripts Main commit `5895b652fbf98a3640de2e91f9588c5ed0f4e1a0`.
- Running `ozzyl-billing:com01-renewal-evidence-20261208` **Healthy**, based on previous exact Production `ozzyl-billing:com01-owner-lifecycle-20261208`.
- Original **80 Compose overlays preserved**; preflight confirmed only app + migrator image changes. All previously active environment values, GL-05AZ read-only report, G07/G08 inventory ALL_SHOPS, G12/G15, Dealer Portal, COM01 Owner Lifecycle and existing Finance policies unchanged.
- Forward-only SQL290 installed using canonical migrator after fresh paired database/private-media backup/restore marker. Production receipts **275→276**, SQL checksum matched; generic POS/Dealer SQL execute denied, restricted Auth Control execute allowed. No PostgreSQL container replacement.
- Live app health/readiness HTTP200, private anonymous Finance reconciliation API HTTP401, existing Dealer/COM01/Owner Lifecycle APIs HTTP401. Public Dealer Registration OFF, Public Subscription Price Catalog `UNCONFIGURED`.
- Live storefront published-product parity **2/2 PASS**. Production database: **0 published Price Versions, 0 Plan Requests, 0 Owner-reviewed SaaS Receipts, 0 Subscription Activations, 0 Commission Previews, 0 Dealers, 0 G15 Opt-ins**. No synthetic money, subscription extension, commission or payout.
- This is a **source-candidate review deployment**, not live Finance-user acceptance: no real source row or authenticated Finance reviewer in Production to exercise full reconciliation.
