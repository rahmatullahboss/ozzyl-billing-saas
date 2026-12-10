# COM-01 — SQL298 Latest Activation Evidence

**2026-12-10 — LIVE VERIFIED · READ ONLY · no monetary or merchant permission change.**

## Purpose
SQL297 could report an old linked plan as the current package if a newer CP70 activation existed without a manual plan link. SQL298 first chooses the canonical latest activation for the shop, then checks its exact source link, price certificate and immutable package version. The owner now sees UNLINKED_LATEST_ACTIVATION if the current activation is not linked, rather than feature keys from a historical activation. An activation with a disabled/ongoing/expired shop or mismatched current expiry is reported as historical. Original legacy shop permissions and contractual return/receivable paths are unchanged. Provider-authenticated and feature-access-applied response fields remain false.

## Source and QA
- Integrated engineering Main: fffc1835e2615b6cbc5bd7b44afe70896883039e.
- Production runtime candidate 540324b22f2abc37df4b5cf0333cfe1a0bbb73c2 was deliberately based on the previous deployed Owner-evidence image source 8809c61f..., cherry-picking only SQL298 and its Schema/UI/QA/manifest changes, not newer undeployed GL05BE/BF/BG Accounting work.
- Isolated PostgreSQL 18 complete schema 284/284 apply, exact migration checksum no-op replay PASS. Signed Owner and Fastify authorization, unpaid requests, missing newest binding and older linked activation handling PASS. The linked-positive QA activation was a synthetic projection fixture with triggers bypassed only in isolated PostgreSQL, not original bank/PSP authentication or a real production money event.
- Mobile Chromium 360px 6/6 PASS; TypeScript and full Web/Vite/API build PASS. Forged paid or granted-feature JSON fails closed.

## Production release
- Running baseline prior to release: ozzyl-billing:com01-owner-package-evidence-20261209, healthy, 283 canonical migrations.
- Built candidate ozzyl-billing:com01-latest-activation-evidence-20261210 (OCI runtime source revision 540324b22f2abc37df4b5cf0333cfe1a0bbb73c2). SQL298 SHA256 d32b9da385e81e8f19b92754c638fc794df9aa94917f2f67b3f1f6634e7735be source/image parity PASS; SQL297 predecessor checksum PASS.
- Strict release admission verified latest encrypted R2 DB and private-media paired backup full independent restore marker 2026-12-10 03:25:01.614 UTC, age 3.65h; 1 media object and 1 active media reference. All 88 original Compose overlays preserved and rendered change limited to the migrate/app image. Finance and Subscription writers remain restricted.
- Guarded schema phase COM01_SQL298_SCHEMA_RELEASE_PASS: exactly one forward-only SQL298 from 283 to 284, original business/Finance row counts unchanged, old app and database containers retained during schema application.
- Guarded application phase COM01_LATEST_ACTIVATION_EVIDENCE_APP_RELEASE_PASS: candidate image healthy, original environment and 88 Compose overlays and PG container preserved, readiness HTTP200, private Admin/Owner endpoint anonymous HTTP401, public price catalog UNCONFIGURED, public Dealer application OFF. Rollback not required.
- Independent post-deploy data readback: 284|0|0|0|0 (migrations, published price versions, plan requests, CP70 activations, source links). Ordinary POS SQL EXECUTE false, restricted Auth Control SQL EXECUTE true, SQL298 latest-unlinked source state present.

## Remaining approvals and safety
No verified external provider/bank payment proof, live paid merchant activation, permission snapshot, new paid feature access, renewal or commission payout occurred. Source-labeled feature lists are read-only information, not usable entitlement grants. SQL298 is forward-only and the old app image can only be used for compatibility-aware app-only rollback. Next work requires independent authenticated payment/settlement, immutable shop-specific active rights and per-route transaction-aware gates, grandfather/downgrade policy and signed live Owner acceptance.