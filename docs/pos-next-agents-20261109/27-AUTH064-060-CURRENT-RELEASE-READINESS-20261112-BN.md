# Auth064 — current 60-entry production release read-only gate

**Date:** 12 November 2026 (Asia/Dhaka). **Scope:** A00 release readiness reader; not deployment authorization.

## Why this exists

The historical `a00-055-release-readiness-readonly.mjs` CP89 script was explicitly scoped to a **51-file** canonical 055 migration manifest and pre-cutover 039/055 ledger. It correctly rejects 060–064 source; its result cannot distinguish a legitimately migrated Auth064 live schema from a broken old migration ledger.

Do **not** change or weaken the historical 055-only gate or its tests to make it return GO. The additive `scripts/a00-064-release-readiness-readonly.mjs` reads the current **60-migration** source, on-host running PostgreSQL ledger, existing paired encrypted R2 DB+private media marker, legacy 039 hardware paperwork status, and current running Docker container's **checkout** SHA. It never mutates money, schema, users, consent, backups or containers and always returns `HOLD_RELEASE_NOT_AUTHORIZED` with exit code 2.

## Verified source-to-live facts

Read-only checks of the current Auth064 live environment on 12 November 2026:

- Exact current manifest length **60**, canonical 001–055 + pinned immutable 056–064 suffix; duplicate numeric versions denied.
- Running `ozzyl-billing-postgres-1` schema_migrations: **60 recorded / 60 source**, zero unknown, zero checksum mismatch, exact prefix PASS, zero pending, stage `ALREADY_064`.
- Backup marker: `2026-11-11T22:45:50.814Z`; checksum-matched encrypted DB backup + isolated PostgreSQL and one referenced private WebP media object reported by the canonical production log; marked **fresh** when checked. **A log marker alone is not a newly reviewed exact-source independent recovery certificate.**
- Running Docker app is healthy. Its source checkout on the server remains `e795f908943c0265c61003b20d0b810401b6083d`, while current GitHub main has advanced beyond that SHA (including BLE single-flight), so `CURRENT_SOURCE_NOT_PROVEN_RUNNING_LIVE` correctly blocks declaring the new fix deployed.
- Docker compose working-dir label + checkout Git SHA is **not** cryptographic image-build provenance, so `liveImageBuildProvenanceAttested:false` remains explicit. A later exact-release image attestation is still required.

## Fail-closed release dependencies

The new gate independently refuses: stale local/remote source SHA; missing/duplicate/divergent migration history; unknown or mismatched SQL checksums; incomplete live ledger; stale or DB-only backup; missing or noncanonical live source checkout; and all unapproved physical witness/restore/release-window steps. Legacy physical paperwork cannot certify a different current source SHA.

**Always pending for full production release:** exact-source SHA encrypted R2 DB+media independently witnessed recovery; current-source 14-case merchant hardware UAT with independent witness; signed release/rollback window; hardware monetary reconciliation; Dealer/provider finance activation disabled by default. A healthy app and completed migration are insufficient to authorize a new Docker release.

## Test record

- `node --import tsx --test tests/a00-064-release-readiness.test.mjs`: **10/10 PASS**, including 060 ledger, stale backup, forged checksums/versions, runtime checkout mismatch and simulated complete paperwork still refusing GO.
- `node --import tsx scripts/a00-064-release-readiness-readonly.mjs`: **expected exit 2** `HOLD_RELEASE_NOT_AUTHORIZED`; live stage `ALREADY_064`, 60/60 with fresh paired backup marker and remaining release blockers.
- The historical CP89 055-only test suite remains **12/12 PASS** and still rejects source after 055 as intended.

## Safe next action

Preserve running Auth064 Docker and all existing backup history. A00 must coordinate new exact-SHA independent recovery evidence, A00/owner signed release window, pending test-device physical merchant acceptance and an explicitly staged rollback image before attempting a new Docker deployment. Only a verified image built from the approved SHA should carry the BLE printing fix live. Never infer that merging a source branch deploys it.
