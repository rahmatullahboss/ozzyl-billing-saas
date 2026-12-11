# OPS-07 / A00 — Compose lineage blocker discovery (2026-12-11)

- Agent: A00 (direct; A01-A12 subagent delegation attempted but all failed with "Free usage limit reached")
- Branch: `task/a00-erp-orchestrator-20261211`
- Base SHA: `14ede991c00e0a482a759de2cac56fe4884f3638` (same as `origin/main`)
- Scope/files (this handoff only): `docs/erp-evidence/OPS-07/A00-compose-lineage-discovery.md`, `docs/erp-evidence/PHARM-01/A10-source-audit-20261211.md`, tracker claim row update.
- Upstream dependency: GL05BN production hold (`docs/POS-GL05BN-PRODUCTION-HOLD-COMPOSE-LINEAGE-20261211-BN.md`).

## Findings (read-only, no production mutation)

- Production app: `ozzyl-billing-app-1` healthy, image `ozzyl-billing:gl05bk-owner-mapping-readiness-20261210`, image revision `c7be27992451cabac109cae2928d1acef8017bee`, PG 286 receipts per labels/runtime docs.
- Running Compose config hash label: `7c244d1d778e700a36a1aad12f392c634ff9854c8daa14b06bf5b29c7282b54b`.
- Reconstructed effective hash (current 92 overlay files as-is): `e321867b447579b3b90b602d374efb5197a11b3ee579033120cbc6281b6c97d7` (mismatch; matches hold report).
- 92 overlay files all exist. 85 match blobs present in git history; 7 do not match any git blob: `ozzyl-g11-065-migration-run-20261113/compose.g11-schema-only.yml`, `ozzyl-billing-production/compose.a00-e6ba1c08.yml`, `ozzyl-billing-production/compose.receipt-96e9f957.yml`, `ozzyl-billing-production/compose.raster-31d8e757.yml`, `/opt/ozzyl-pos/releases/ozzyl-billing-direct-20261203/image.yml`, `/data/pos/ozzyl-storefront-publish-release-20261204.yml`, `/data/pos/ozzyl-ui-v2-8569e170-release.yml`.
- 20 files restored 2026-12-11 05:27; base `ozzyl-barcode-only-production-candidate-20261114/compose.yml` mtime 05:36 and contains added empty `OZZYL_G07_PILOT_SHOPS`/`OZZYL_G08_PILOT_SHOPS` env entries. Running container env does NOT contain those two keys (it has `ENABLE_G07_CYCLE_COUNT=true`, `ENABLE_G08_PRODUCT_VARIANTS=true`). Rendered config from reconstructed files includes those two empty keys (env drift candidate).
- Scratch-only variant tests (`/tmp/opencode/compose-recover/`) could not reproduce expected hash. Single-file historical-blob substitution also did not reproduce. No secret values were printed.
- Existing guard in `scripts/gl05bn-live-app-release.mjs` correctly fails closed on hash drift (`GL05BN_PARENT_COMPOSE_CONFIG_HASH_DRIFT`). This guard must remain.

## Blocker / next action

- **BLOCKED (safety):** Exact original effective 92-layer Compose config hash not reproduced. Cannot deploy GL05BN without bypassing safety guard.
- Next safe actions (need owner/operator access to original deploy invocation evidence): (1) locate original deploy command/context that produced hash `7c244d1d...` (shell history/CI-less operator log/compose project metadata) and replay hash with same project dir/env-file order; (2) compare normalized rendered service config field-by-field against a trusted snapshot if one exists outside mutable worktrees; (3) only after exact hash parity proof, run GL05BN preflight then guarded app-only release.
- No production config, container, DB, volume, backup, or secret was changed.
