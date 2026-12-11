# GL-05BN — Production Hold: exact Compose lineage mismatch

> **Historical HOLD superseded:** GL05BN has since been deployed through the separately reviewed controlled runtime-parity release, [GL05BO LIVE evidence](POS-GL05BO-CONTROLLED-REBASELINE-LIVE-20261211-BN.md). The old Compose hash itself was **not** recovered. Financial journal posting remains NO_GO. The remainder of this document preserves the original pre-release findings.

**Audit date:** 2026-12-11. **Main feature source:** `629c79cf3cb6257f1d12cc21badd057e8468161b`. **Production app remains:** `ozzyl-billing:gl05bk-owner-mapping-readiness-20261210` **Healthy**, image revision `c7be27992451cabac109cae2928d1acef8017bee`. **GL05BN image built, not deployed.**

## Verified GL05BN scope

Owner-only, read-only 20-result Purchase Receipt picker with pairwise keyset pagination and manual UUID fallback was implemented and merged. Local production TypeScript/build PASS, Fiscal Chromium 10/10, Chart Chromium 14/14, both isolated PG18 Gain/Loss canonical migration/replay 286/286 PASS, Owner API proof/401/403/422 PASS, existing GL05BM stored journal/audit tamper tests 10/10 PASS. **No financial writer, payout or new SQL migration.**

## Production admission investigated

1. Initial parent Production app Healthy, PostgreSQL schema 286; Source-to-GL ledger remains financial NO_GO.
2. Production Compose container label listed **92** overlays, **20 historical YAML paths missing** because previous worktree directories were removed. All 20 file *contents* were reconstructed from immutable Git history into the original paths; no existing configuration files were overwritten. Their provenance can be independently retrieved via `git log --all -- <path>` and `git show <commit>:<path>`.
3. The reconstructed effective app Compose hash was **`e321867b447579b3b90b602d374efb5197a11b3ee579033120cbc6281b6c97d7`**, but running app's `com.docker.compose.config-hash` label is **`7c244d1d778e700a36a1aad12f392c634ff9854c8daa14b06bf5b29c7282b54b`**. Later Git versions of historical `compose.yml` are not necessarily exact copies of formerly deployed worktrees. Two empty G07/G08 pilot environment keys are present in reconstructed Compose but absent from the running container. Candidate historical base versions did **not** reproduce the exact live service hash. A temporary experiment with Compose `!reset` likewise did **not** establish parity and was reverted.
4. GL05BN's guarded release script now **fails closed** on this mismatch: `GL05BN_PARENT_COMPOSE_CONFIG_HASH_DRIFT`, before any image cutover. It also requires exact source image revision, Compose history, backups, canonical migration SHA, denied application ledger writer grants, environment/volume/settings parity, and rollback.
5. The scheduled backup checkout also contained broken `.env.production`, `backups/production`, and `logs` symlinks to removed historical worktrees. Links were restored to the existing canonical private Production environment, durable encrypted backup directory and backup log without copying credentials or archive bytes.
6. The canonical authenticated backup trigger, with ephemeral runtime app environment passed only to its subprocess, produced a **real encrypted private R2 DB+media backup**, independently downloaded and checksum matched, PostgreSQL restored in isolation, media restored, and appended a genuine paired marker. A00 read-only check: `FRESH_DB_MEDIA_RESTORE_MARKER`, latest `2026-12-11T05:32:53.905Z` UTC, **45** verified markers, media objects 1/metadata references 1. Production DB was not changed by the backup.
7. A13 scheduled script lineage read-only audit now reports `SCHEDULED_SOURCE_MATCH` and fresh backup proof; this audits current source and marker, **not a successful next cron run**. The reconstructed scheduled environment may still need separate cron runtime credential handling; do not infer future backup success without an actual scheduled-run receipt.
8. Re-verified Production app `gl05bk` Healthy, unchanged. **No GL05BN production cutover was attempted** after the hash mismatch. No Production schema or financial data changes, no posting calls.

## Required for safe app-only deployment

Recover the original effective 92-layer Compose service configuration from a trusted deployed-source snapshot or deterministic equivalent **and prove its exact current-container configuration hash**. Then run GL05BN preflight with fresh paired backup, validate new image SHA and only `app.image` diff, guarded app-only cutover, Owner anonymous endpoint 401, healthy `/api/ready`, unchanged PostgreSQL 286/container and source/journal counts, and rollback on any failure. Do not downgrade/remove the hash gate to force this release.

**Status: Source merged and locally QA-verified; Production deployment HOLD, financial journal posting remains NO_GO.** Real merchant AP records, Owner-approved account mapping, independent bank settlement proof, and financial posting approval are separately missing and must not be fabricated.
