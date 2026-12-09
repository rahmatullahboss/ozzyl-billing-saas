# COM-01 — Owner-only Package Evidence (2026-12-09)

**Release: LIVE VERIFIED · READ ONLY · NO PAID ENTITLEMENT GRANT.**

## Problem and scope
The old CP70 SaaS entitlement activation records do not themselves store an immutable plan version or feature-rights snapshot. SQL293 has a separate immutable original Owner-reviewed receipt ↔ plan request binding, and SQL296 adds prospective package feature metadata. Neither an unpaid request, manual source association nor historical activation is independently authenticated PSP settlement or automatically safe to grant new merchant features.

## Implementation
- Main executable source `8809c61f6655d56f419b4c136ef07339add9db7c`; feature source `0a72bd55a90cdc397bf3f73cd7cb607720948dd8`; release operator source `99423ccbd3ca16c38d7f010843c12491db1b71ef`.
- Forward-only SQL297 `platform_owner_subscription_package_evidence`: live owner signed-session + active membership check, restricted Auth Control EXECUTE only, `ozzyl_app` and Dealer denied; no direct business table write.
- Read-only conditional evidence paths: `LEGACY_UNCHANGED`, `UNPAID_REQUEST_ONLY`, `BOUND_NOT_ACTIVATED`, `REFUND_REVIEW_REQUIRED`, `HISTORICAL_SOURCE_ONLY`, `POLICY_UNCONFIGURED`, `LINKED_ACTIVATION_REVIEW_ONLY`. Source-linked path requires same shop, linked original receipt, matching price certificate, existing CP70 activation, historical plan version and configured featureKeys. Refund, disabled/expired and unconfigured policy avoid feature claims. Output always `providerAuthenticated=false` and `featureAccessApplied=false`.
- Reuses `/api/shops/:shopId/subscription-lifecycle` and existing bilingual Owner card. It does **not** modify merchant access, trial, expiry, payments, payouts, pricing or G07/G08; no new financial writer/ledger. Client rejects forged positive payment/permission claims.

## QA
- Synthetic isolated real PostgreSQL18: **283 canonical migration apply + exact checksum replay PASS**; owner/cashier/foreign/revoked session authorization, unpaid quote without feature activation, legacy and disabled/trial states, and real Fastify HTTP no-store PASS.
- Mobile Chromium 360px **5/5 PASS**, full TypeScript and Vite/Web/API build PASS. Owner-reviewed positive activation ↔ plan source with actual bank/PSP settlement was **not tested against real Production merchant records**.
- Preflight initially refused SQL297 because previously verified paired backup from 03:25 UTC was older than the strict 12-hour release threshold. The failed preflight did **not** alter Production.
- Independent encrypted PostgreSQL R2 upload/download checksum/isolated full PostgreSQL18 restore plus private-media encrypted upload/download checksum/independent object restore and DB metadata reconciliation PASS; fresh paired marker `2026-12-09T16:12:40.507Z`, 1 media object and 1 active metadata reference; backup runner confirms original app and schema282 unchanged before logging canonical receipt.
- Re-run guarded `COM01_SQL297_PREFLIGHT_PASS`: exact parent `ozzyl-billing:com01-package-feature-policy-20261209` healthy, candidate `ozzyl-billing:com01-owner-package-evidence-20261209` image digest SQL297 matches source SHA `f2ccd48bacbe302fe9e783a1fdeebb48a69a032915fd079d74bed508aadea30b`; SQL296 original checksum, restricted financial writer privileges and 87 original Compose overlays PASS; app/migrate image-only diff.
- Guarded `COM01_SQL297_SCHEMA_RELEASE_PASS`: canonical SQL **282→283**, exactly 1 new checksum-locked migration, source counts unchanged, prior app + PG container unchanged during schema, GL writer still denied.
- Guarded `COM01_OWNER_PACKAGE_EVIDENCE_APP_RELEASE_PASS`: image-only deployment healthy, app environment, PG container and 87 historical overlays unchanged, `/api/ready` 200, protected Admin/Finance/Owner anonymous 401, public pricing `UNCONFIGURED`, public Dealer application OFF; rollback not required.
- Independent live readback: running image healthy and exact source OCI label; SQL census `283|0|0|0|0` canonical migrations | published plan sets | plan requests | entitlement activations | receipt links. Dedicated Auth Control function EXECUTE yes, ordinary POS EXECUTE no.

## Boundaries and next
No verified PSP/bank-source-backed feature grant, no actual merchant paid activation, no commission posting or automatic renewal. The new SQL297 is forward-only. Existing previous Production image is a possible app-only rollback without dropping SQL297, after normal preflight. To enforce plan feature access in canonical routes, first introduce an immutable, authorized shop-specific entitlement snapshot tied to independently verified paid receipt and explicitly reviewed grandfathering/downgrade policy; test financial, tenant and legacy rights. Never derive a production feature grant from owner-reviewed manual statement alone.
