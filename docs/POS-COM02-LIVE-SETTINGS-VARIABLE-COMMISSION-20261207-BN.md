# Ozzyl POS — COM-02 Production Live Release (7 December 2026)

Current verified scope: versioned Commission Settings LIVE; variable percentage contract/preview engine LIVE; financial earnings, payout and external payment verification NOT enabled.

## Source & release
- Canonical Main feature commit: 9f46fc785702231c35ea5903f8a7095d5bdb4dfb. Exact staged live-base release source: 7b28fe0881ca5018a176329a276ede3b2437fcff. Release operator scripts: 343ea67b. Branch: release/com02-live-overlay-20261207.
- Running image: ozzyl-billing:com02-percent-v1-20261207 (healthy). Prior Settings image: ozzyl-billing:com02-settings-5b7c9952. Preserved current OPS-01 inventory systemwide feature and Owner overrides. Existing 66 Compose overlays preserved; new app/migration overlays each changed one image only.
- PostgreSQL 18 canonical migrations: SQL277 262→263, SQL278 263→264. Each applied with checksum verification. Existing installed migration hashes, DB container, financial source rows preserved.
- A fresh 2026-12-07 encrypted DB+private media R2 backup passed checksum and isolated restore (freshness marker 2026-12-07T16:28:31.706Z, one media object/ref).
- Restricted Dealer runtime login ozzyl_dealer_commission_runtime provisioned with group ozzyl_dealer_platform, distinct from app/owner/other financial writer. Secret in canonical POS protected environment (mode 0600), never stored in Git or chat. Real container PostgreSQL login succeeded, publisher execute true, policy table DML false.

## Verified acceptance
- Variable-percent local code: TypeScript PASS, shared web/API build PASS, CP66/CP73 12/12 PASS with 12.5%, 35%, legacy 50%, exact fractional paisha and fail-closed non-payable checks.
- Real isolated PostgreSQL 18: 264/264 migration apply and replay PASS, signed contract policy mismatch rejected, 12.5% contract stored only with matching published policy version and rule snapshot. Real synthetic non-owner Fastify admin HTTP and revocation PASS.
- Real Production: healthy app, /api/health and /api/ready HTTP 200; unauthenticated Dealer capabilities and Commission Settings HTTP 401; public dealer intake and Dealer portal OFF; G07/G08 anonymous 401; public storefront 2 expected/2 visible PASS. Database still has 0 policy rules, dealers, signed contracts, commission previews and receipts.
- One enabled email-verified Platform Admin exists. An authenticated real-Owner browser session was NOT used or impersonated, so merchant-facing owner UAT remains unverified.

## Financial & commercialization boundaries
- LIVE: global/per-partner settings draft/publish/read/preview, percent/fixed/combined configuration preview, zero/disabled, effective version and audit; percent-based signed contract guard and exact rate-derived non-payable preview. Historical gross-half fields remain immutable 50% evidence.
- NOT completed: verified original subscription payment/provider settlement, financial accrual/ledger liability, commission rounding approval for actual payout, refund/chargeback liability reversal, manual payout with immutable paid history, signed-contract endpoint activation, public partner application and portal. Fixed/combined rule terms and plan/group/renewal overrides remain preview-only for actual payout. Empty policy does not create a default or payable.
- COM-01 subscription plans/pricing/renewals, PAY-01 provider QR, OFF-01 safe offline sales and TAX-01 legal VAT work remain distinct from COM-02.

Older SQL277-only status documentation was a historical stage. Canonical Master Tracker controls current progress; current release branch/worktrees are evidence-bearing and retained.