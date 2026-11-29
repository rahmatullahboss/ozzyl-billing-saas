# A00 — Production encrypted DB + private-media paired R2 V2 receipt metadata

**Date:** 2026-11-29. **Base GitHub Main:** `7c55405f73d5632edccb4f1c85d641a1d81ec743`.
**Branch:** `task/a00-paired-r2-recovery-receipt-20261129`.
**Code:** `scripts/a00-r2-paired-receipt-readonly.mjs` (source-only, read-only, does not touch R2 or Production).

## Actual protected-log reconciliation

Read the canonical protected backup log as a regular nonsymlink file, choose the latest authentic `OFFSITE BACKUP PASS` marker, and reuse existing `selectCP88PairedR2Receipt` validator. It verifies exact V2 DB object identity, exact paired media object naming, matching day, original archive generation and metadata counts, nonempty SHA-256 ciphertext digests, embedded previous independent restore PASS marker and DB/media generation gap limited to 180 seconds. It prints no object path, key, ciphertext hash, customer data or credentials.

Command:
```sh
node scripts/a00-r2-paired-receipt-readonly.mjs
```
Actual **exit 0** result:

- DB archive UTC **2026-11-29T03:25:02.072Z**
- Private-media archive UTC **2026-11-29T03:25:19.501Z**
- Paired generation gap **17 seconds**
- One private-media object for one original metadata reference
- Both 64-hex ciphertext SHA-256 receipt fields present and object naming/timestamp validated
- Log asserts prior independently restored DB+media
- No R2 object fetched, no encrypted bytes decrypted, no container/database created, no Production mutation

**Critical distinction:** this verifies private receipt **metadata/provenance**, not R2 object existence, actual downloaded ciphertext SHA equality, independent decryption, live database restore or exact-candidate restored-app authenticated/media smoke. Those are still mandatory.

## Remaining authorized recovery action

Run the already-existing `scripts/cp88-r2-joined-media-restore-qa.mjs` from a **genuine non-CI authorized local POS environment** with exact clean source SHA, protected original `.env.production`, existing required private backup key and owner-controlled R2 read authority. It already enforces SHA/clean-worktree/permissions/source-path checks, R2 GET-only, checksums, disposable PostgreSQL18 restore, restricted roles and media joining, without live writes. Current Pos tool's process environment sets `CI=true` and this script refuses CI intentionally. **Do not set the guard to false merely to force a PASS.** Operator must verify an actual non-CI execution context and protected credentials; do not share keys.

After independent R2 joined restore: complete exact reviewed 232-schema restored-app authenticated smoke and private media, verify original financial/stock row hashes and measure RPO/RTO, postcommit repair and failback on isolated restore before issuing Production GO.

## Independent A6 recovery-source review

In the separately clean A6 checkout, exact `eda640e4a2f3b93da8871606d83b7b1f4adfe857` executed this read-only script, exit **0**, with identical UTC generation/time gap and counts. A separate A6 read-only source reviewer returned **scoped metadata PASS** for private nonsymlink log-file guard, newest marker selection, paired V2 naming/timestamps/digest-format, nonexposure of object paths/hashes/secrets and no remote network access. It explicitly retained **full recovery HOLD** pending actual independent R2 GET+SHA/decryption, restored application authenticated/private-media smoke, original row hashes and measured RPO/RTO/failback. This is not an external R2 byte-restore signoff.

No additional backup generated. No source SQL or customer data changed. Main merge, backup marker and this metadata report are **not** a successful deployment.
