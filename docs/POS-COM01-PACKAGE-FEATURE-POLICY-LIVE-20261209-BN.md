# COM-01 Package Feature Policy — Production release (2026-12-09)

**LIVE VERIFIED — prospective package policy metadata only. Not subscription activation, payment or merchant feature gating.**

## Source and design
- Engineering candidate `1f7aeb3c`, Main executable integration `51e50ada`. Existing Subscription Plan Settings extended with optional `featureKeys` and checkbox UI; SQL296 changes existing authorized, versioned SQL279 publisher and SQL281 public price projection, without duplicate subscription engine or direct table DML.
- Missing featureKeys means legacy/unconfigured; [] is an explicit empty future package list. Unknown, duplicate, wrong-type or oversized feature IDs rejected. Existing signed Platform Admin session, immutable version, CAS, idempotency and pricing remain authoritative. Public pricing excludes prospective features; G07/G08 access, trial and historical shops unchanged.

## Tests
- Disposable real PostgreSQL18: **282/282 migrations apply + 282 checksum no-op replay PASS**. Version, idempotency, invalid/duplicate feature denial, revoked Admin, ordinary app/Dealer denied and real Fastify public price projection PASS.
- Chromium mobile 360px **2/2 PASS**, `tsc --noEmit` PASS, full Web/API `npm run build` PASS. These are isolated synthetic tests, not a real paid activation.

## Production guard and admission
- Parent image `ozzyl-billing:gl05bd-supplier-return-carrying-cost-20261209` healthy, schema281. Candidate `ozzyl-billing:com01-package-feature-policy-20261209` inherits all features, OCI source label `51e50adad6875f0eff51c766c43684d6ab3c5045`.
- Initial preflight failed solely from a script SHA256 output parser (filename not trimmed); production unchanged. Script corrected at `0b66ce1b`. Repeat preflight PASS: SQL295 checksum; SQL296 source=image SHA256 `dfd943646af89d14da44478ada11539c6bba05d72907893690a64bb9bc5ec2bd`; existing **86 Compose overlays** unchanged except candidate app/migrate image; encrypted offsite PostgreSQL+private-media backup with independent restore marker **5.65 hours old**; restricted GL/admin permissions retained.
- Canonical guarded schema phase `COM01_SQL296_SCHEMA_RELEASE_PASS`: **281 → 282**, applied 1, SQL checksum matched, financial source row census unchanged, previous app + PostgreSQL containers unchanged. No artificial money/source records.
- Guarded app phase `COM01_PACKAGE_FEATURE_POLICY_APP_RELEASE_PASS`: exact new image Healthy, prior app environment and existing 86 overlays unchanged, PostgreSQL instance unchanged, origin `/api/ready` HTTP200, private Admin/Finance GET HTTP401, public catalog `UNCONFIGURED`, public Dealer registration OFF, root HTTP200, no rollback.
- Independent post-run production readback: `282|0|0|0|0` = canonical migration count | published price versions | unpaid plan requests | entitlement activations | immutable source links. No real pricing publication or merchant UAT.

## Rollback and next dependency
SQL296 is forward-only; never delete or change its recorded checksum. Parent GL05BD app is preserved, but old strict Settings decoder may not read a future plan version containing featureKeys. Verify policy count and use a compatible forward app before rollback after publication. Next: immutable shop-specific activated entitlement snapshot backed by genuine verified receipt, explicit grandfather policy, and fresh server-side authorization. Do not silently revoke existing shop rights or enable incomplete accounting writers.
