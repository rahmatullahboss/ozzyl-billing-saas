# OPS04 — Pharmacy MRP code/schema-only release (2026-12-12)

**Prepared but NOT activated:** Pharmacy clinical/dispensing feature remains independently unapproved and production-disabled. No automatic DGDA, MedEx or HMS remote synchronization is authorized by these scripts.

## Exact forward-only scope
- Canonical SQL311 global non-PHI medicine reference publication; SQL312 nullable immutable supplier-GRN batch printed MRP with original FEFO price ceiling; SQL313 immutable shop-scoped product/reference mapping. No existing invoice, patient, stock, cost or purchase price backfill.
- Shared Fastify/React/Capacitor source already merged to Main; new image deliberately inherits the current **GL05BR** runtime and only replaces compiled `dist/server`, `dist/web`, and `dist/sql`. G07/G08 Web build defaults fixed true, existing Docker labels preserved.
- A specific guarded release script `scripts/ops04-pharmacy-guarded-live-release.mjs` supports `build`, `preflight`, `apply`. All stages must run on a clean, exact `origin/main` checkout with the original production app image, healthy PostgreSQL, exact 296 checksum receipts, fresh paired off-site DB+media restore evidence, healthy storage, **zero enabled pharmacy products, batches, verified operators and no global approval**. The proposed manifest adds exactly SQL311–313, bringing installed receipts to 299.
- Dynamic Compose preservation: checks every current historical overlay and PostgreSQL config hash, compares proposed normalized service objects to the original except `app.image`, `migrate.image`, and an exact runtime variable-reference override of the existing app Env. Never writes literal credentials to the overlay. Preserves ReadonlyRootfs, private network, volumes, app security options, healthy PG and all existing runtime flags.
- Apply requires explicit environment guard `OPS04_CODE_ONLY_APPLY=YES`. Run the canonical migration job then app swap; if app/HTTP verification fails, restore the previously healthy app image without destructive schema rollback. Post-checks include schema299, anonymous medicine-price admin 401, anonymous Global Price Center 401, Pharmacy price quote 404 (disabled), no new pharmacy rows, preserved G07/G08, existing app environment and PG container identity.

**This is not permission to turn `ENABLE_MUS04_PHARMACY=true` or `pharmacy_global_authority.approved=true`.** Real Pharmacy dispensing/OTC registration, operator verification and source-data licensing remain independent decisions. Generic retail Global Price Center was already released separately and is not modified by Pharmacy reference prices.

Verification and actual final Main/deployed image SHAs must be appended only after the commands have succeeded. An unrun release script is not a live receipt.
