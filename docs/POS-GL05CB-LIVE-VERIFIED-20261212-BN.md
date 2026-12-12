# GL-05CB — Independently verified Production LIVE app-only release

**Date:** 2026-12-12. **Functional Main commit:** `caea7bd3f4c5df4c4571c71dc2ca2ffdb04dad66` (GL05BZ). **Exact released source:** `654e5b815b096b7fa9e04fcc8bac2211460fd78b`, image `ozzyl-billing:gl05cb-payment-evidence-20261212`.

## Recorded release gates

GL05CB is source-pinned against the prior Healthy Production GL05BX image `ozzyl-billing:gl05bx-ap-full-cohort-20261212` source `cbd761f91223f2b7d4dd35e26e80f8bb39305c2e`. Only new recorded payment diagnostics are included, rather than other newer Main changes.

- `GL05CB_CONTROLLED_REBASELINE_PREFLIGHT_PASS`: matched PostgreSQL Compose hash, verified exact existing runtime parity, 29 inherited application environment overrides, schema 299, SQL300 source checksum and denied financial writer grants. No production state changed during preflight.
- Recent paired encrypted R2 Production database + private media backup, checksum and isolated restore marker confirmed, `latestUtc=2026-12-12T03:25:01.899Z`.
- Prior historical application Compose hash remains unrecoverable (`oldAppComposeHashMatch:false`); **do not describe it as recovered**. Controlled app-only runtime parity compares live environment, security HostConfig, network, mounts and ports and uses an app-image-only overlay with no embedded secret values.
- `GL05CB_APPROVED_APP_REBASELINE=YES node scripts/gl05cb-runtime-parity-app-release.mjs app` actually returned `GL05CB_APP_ONLY_RELEASE_PASS`: new image Healthy, original PostgreSQL container unchanged, app environment and HostConfig matched exactly, original financial/source table row counts unchanged, financial journal posting grants still OFF and rollback not required.

## Independently checked live proof

- Docker running app exactly `ozzyl-billing:gl05cb-payment-evidence-20261212`, `org.opencontainers.image.revision=654e5b815b096b7fa9e04fcc8bac2211460fd78b`, `org.ozzyl.gl05cb.payment-evidence=true`, health **Healthy**. PostgreSQL Healthy.
- `GET /api/ready` HTTP **200**; new Owner-only `/accounting/supplier-ap-payment-evidence` anonymous HTTP **401** and existing source integrity API anonymous HTTP **401**.
- Active bundled Web asset includes action `Review Recorded Payment Evidence`.
- Production schema migrations **299**; recorded purchase receipts **0**, payables **0**, supplier payments **0**, GL journal entries **0**; `ozzyl_app` journal INSERT privilege **false**.
- Latest canonical GL05AW live read-only audit: **299/299 immutable source SHA256 receipts verified**, NO_GO/exit code 2, no independent bank/mapping/journal authorization.
- Pinned exact release build/QA: focused unit **7/7 PASS**, full Fiscal Chromium 390px **13/13 PASS**, TypeScript and Web/API build PASS. Actual new SQL executed on live Production PostgreSQL in `REPEATABLE READ READ ONLY` shop-scoped transaction, returned `NO_RECORDED_SUPPLIER_PAYMENTS` with no posting or settlement claims.
- No numbered SQL migration, generic journal writer grant, financial DML or new approval was introduced.

## Remaining business conditions

This milestone completes GL05BZ/GL05CB read-only recorded Supplier Payment diagnostics and safe live rollout. **Full Supplier AP Financial Posting remains NO_GO**, not because of schema or UI defects, but because real merchant purchase/payable/payment sources and external signed settlement evidence, independent accountant-approved current account mapping and source-locked GL journal audits are absent. Manual POS entries must never be treated as verified external bank/cash movements.

Maintain parent-pinned rollback and re-establish runtime parity before any future app image replacement, especially if another contributor deploys OPS04 or other services.
