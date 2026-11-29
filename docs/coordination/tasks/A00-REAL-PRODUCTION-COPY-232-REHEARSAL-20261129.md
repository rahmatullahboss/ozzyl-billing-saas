# A00 — Fresh Production read-only copy: real 72→232 schema and all original-data parity

**Date:** 2026-11-29 Asia/Dhaka. **Exact reviewed source baseline:** `0ed54568697ee569823d2c92ff10da7eae01d11a`. **Live service:** `ozzyl-billing` Docker Compose `ozzyl-billing-postgres-1` (`postgres:18`, healthy); `ozzyl-billing-app-1` healthy. This task creates only a new opt-in, read-only-production-copy rehearsal script and QA report. **No Production migration/deploy/write/backup file/flag change.**

## Why this is different from prior synthetic QA

Prior 72→232 demonstrations used synthetic users, payments and stock. This run read the **actual canonical Production database** using PostgreSQL `pg_dump -Fc` (MVCC snapshot, no application write) and restored the archive **through a direct local pipe** into a random temporary Docker `postgres:18` container with `--network none` and `--tmpfs /var/lib/postgresql:rw,size=512m`. It did **not** write or upload plaintext dump bytes to the host, GitHub or any external system. The clone's PostgreSQL cluster-only roles and inherited role membership options were reproduced without login passwords. Existing Production owner/app secrets were not copied. A disposable private `a00_qa.baseline` table inside that RAM-backed database recorded hashes and counts for **all 104 original public ordinary tables**.

The production copy's 72 installed filenames and SHA-256s were checked against existing owner-attested canonical lineage (`926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7`) before any copy. Canonical original data was restored using `pg_restore --exit-on-error --single-transaction`. The **87 immutable registered + 145 review-only** pinned proposed SQL were staged from `a00-g11-owner-232-review-package.mjs`; only the **15 pending registered 073–087 + 145 proposed = 160** were applied, with per-file SHA-256 ledger inserts in **one disposable transaction**, the canonical advisory lock and original owner role context. The real Production host received no DDL, INSERT, UPDATE or DELETE.

The real-data upgrade checked every original column and its value via per-table count and full selected-original-column row fingerprint. It compares *all 103 non-migration public tables* before and after upgrade (including original empty tables), ignoring only `schema_migrations` because adding 160 entries there is explicitly expected. It separately asserts clone ledger 232 and unchanged live canonical raw ledger **72**. It then verifies the **effective last-writer** function and actual restricted-role/RLS state on the upgraded real-data clone.

## Exact accepted command/result

```sh
A00_REAL_PRODCOPY_QA=YES NODE_ENV=test \
  bash scripts/a00-production-copy-offline-232.sh
```

Latest executable result **exit 0**, approximately **8 seconds**:

```
A00_REAL_PRODUCTION_COPY_72_TO_232_DATA_COMPAT_PASS originalDataTablesVerified=103 originalDataPreserved=true effectiveACL_RLS=true liveLedger=72 cloneLedger=232 productionSql=false
A00_PRODCOPY_CLONE_CLEANED
```

Additional real-data role/function checks included: `ozzyl_app` not superuser/bypass-rls/createrole, no app read of `schema_migrations`, no marketing writer unscoped `shops`/`memberships` SELECT, scoped owner-view SELECT, FORCE RLS on **15** SMS dispatcher-readable tables, effective mixed sealed/loose full-return function and original-paired G10 protected refund deferred guard.

## Independent read-only script review and corrections

An independent local OpenCode plan-mode source reviewer was run with edit, shell, external network and task dispatch all denied. It returned **PARTIAL** with four focused hardening recommendations for the QA-only script, **not** a finding of live-production writes:

- The initial substring tmpfs check now requires **exact** `/var/lib/postgresql` mount options `rw,size=512m`, no other Docker disk mounts and `HostConfig.NetworkMode=none`.
- The cleanup now uses a per-run cryptographically random container name, only stops a labeled container actually started by the same invocation, and only deletes the exact `mktemp` task-owned six-character temporary directory under `/tmp/ozzyl-agent6-prodclone-`.
- The one-transaction migration application uses actual `psql --single-transaction -f /dev/stdin -v ON_ERROR_STOP=1`, with no explicit premature `BEGIN/COMMIT` wrapper in the generated file. The earlier source-side canonical migrator forced-rollback test remains separately documented.
- The `232` review package's original source/checksum and staging receipts are no longer suppressed, ensuring the operator can observe `A00_G11_OWNER_232_DISPOSABLE_STAGE_PASS` and `A00_G11_OWNER_232_REVIEW_PACKET_PASS`.

After implementing all four, the fresh-production-copy run again returned **exit 0** (8.182 seconds), **103/103** old non-migration tables, original 72 live rows unchanged, upgraded 232 ledger, final effective authorization and FORCE RLS PASS, plus self-owned container cleanup. Bash syntax check PASS. The read-only reviewer was a scoped tool; this task does not claim comprehensive independent V1 certification.

### Fail-closed iterations, explicitly not production changes

1. A first isolated invocation exited before restore when Docker's PG18 temporary init server reported readiness; own clone removed. Added final post-init startup readiness proof.
2. A subsequent actual full real-data 160-SQL upgrade hit only the *expected* data-fingerprint change in `schema_migrations`. No historical business data discrepancy was reported; corrected the checker to exclude this deliberately changing ledger while checking its final entry count separately, without weakening any business-table fingerprint.
3. After correction the full real-data 72→232 exercise **passed**, then passed again with a post-upgrade check of actual FORCE RLS, scoped roles and final refund/return routine definitions.
4. Strengthened collision cleanup (random per-run QA container and cleanup only after this invocation actually started it), pinned live ledger, verified Docker tmpfs/mount override behavior using a separately cleaned task-owned dummy container. No temporary real-data container remained.

## Correct interpretation / outstanding release gates

This adds **real historical data upgrade compatibility** to prior synthetic canonical `src/migrate.ts` transaction/rollback/replay and source-authenticated Finance/G11/G16/Pharmacy tests. This particular full 160-file copy exercise uses a bounded, one-transaction `psql` replay of *exact staged SQL + original checksum ledger* rather than invoking the Node migrator, because the source data is contained in a network-disabled RAM-only Docker instance. Never treat this as a new canonical-migrator functionality test. It also does not prove private media/R2 parity, actual merchant Android10 scanner or Bluetooth/USB POS58/POS80 printer performance, external provider settlement, application restore HTTP smoke, or independent whole-V1 source certification.

**Despite the real-data PASS, admission remains HOLD**: all 145 forward entries are still `review-only` with `productionSqlAuthorized:false`, the independent final entire-V1 certification and physical merchant operator/hardware acceptance are incomplete, and the exact candidate needs its qualified release signoff. Do not silently modify `src/migration-manifest.ts`, mark proposed SQL admitted, or use this real-data rehearsal to mutate the canonical Production DB. Source 72 and current healthy live runtime remain unchanged.
