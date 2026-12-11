# OPS-07 / A00 — GL05BN compose-hash parity proof (read-only)

- Date: 2026-12-11
- Scope: read-only inspection only. No production file/container/env/secret/DB changed.
- Running app: `ozzyl-billing-app-1` healthy, image `ozzyl-billing:gl05bk-owner-mapping-readiness-20261210`, revision `c7be27992451cabac109cae2928d1acef8017bee`.
- Running config hash (label): `7c244d1d778e700a36a1aad12f392c634ff9854c8daa14b06bf5b29c7282b54b` (expected by guard).
- Reconstructed hash previously observed: `e321867b447579b3b90b602d374efb5197a11b3ee579033120cbc6281b6c97d7`.

## Evidence
- Compose project config_files (from container label): 94 files; first is `/data/pos/ozzyl-barcode-only-production-candidate-20261114/compose.yml` (working_dir `/data/pos/ozzyl-barcode-only-production-candidate-20261114`, env file `/data/pos/ozzyl-billing-production/.env.production`).
- On-disk candidate compose mtime/ctime: `2026-12-11T05:36:19.345560+00:00` (after container start `2026-12-10T15:31:06Z`), content currently byte-identical to `/data/pos/ozzyl-billing-saas/compose.yml` (`c2e076bb...`).
- Current candidate compose requires `BILLING_AUTH_CONTROL_DATABASE_URL` / `BILLING_AUTH_SESSION_DATABASE_URL` / `BILLING_CONSENT_WRITER_DATABASE_URL`; on-disk env file (`/data/pos/ozzyl-billing-production/.env.production` -> `/data/pos/ozzyl-billing-saas/.env.production`) lacks these keys. Running container env *does* contain `AUTH_CONTROL_DATABASE_URL`, `AUTH_SESSION_DATABASE_URL`, `CONSENT_WRITER_DATABASE_URL` and DEALER/G11/G07-G08 vars.
- Reproduction attempts (read-only `docker compose ... config --hash app`):
  - current config_files + current env file: **failed interpolation** (`BILLING_AUTH_CONTROL_DATABASE_URL` missing).
  - old barcode-qa base compose + current overlays + current env: hash `6c814656...` (mismatch; also inconsistent with running AUTH env presence).
  - current compose + current overlays + current env + AUTH/DEALER injected from running container env values: hash `1c2925b9...` (mismatch; not faithful because original interpolation inputs unknown).

## Conclusion (safety)
- Exact running hash `7c244d1d...` cannot be reproduced from on-disk state alone without original interpolation inputs used at launch.
- GL05BN guarded preflight/release remains **blocked** by fail-closed config-hash drift guard. No bypass.
- Permanent resolution requires trusted original deploy context/env proof or a controlled, operator-approved compose-lineage rebaseline plan that preserves running service/env and is separately verified; not performed.
