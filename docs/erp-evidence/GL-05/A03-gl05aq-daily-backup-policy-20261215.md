# GL-05AQ — Align GL05AN app-only release with existing daily paired backup policy

2026-12-15. Base verified Main `75301cc357b85e7cca1abec56d175c9031f2ac61`.

The GL05AN **app-only** release script had an extra rolling `Date.now() - latestUtc < 12 hours` prerequisite after already calling the strict `a00-audit-backup-freshness-readonly --require-paired-media` gate. Production encrypted PostgreSQL + private-media R2 backup is scheduled **daily 03:25 UTC**, and the owner's 2026-11-15 documented policy explicitly forbids repetitive manual backup/restore runs for normal code/build/release work. That extra check denied a valid daily paired restored marker during the second half of the schedule.

GL05AQ removes **only** that extra rolling 12h cutoff and calls the already-existing pure `qualifiesPairedBackupRestore(report)` predicate. Required fields remain: `FRESH_DB_MEDIA_RESTORE_MARKER`, matching encrypted DB restore, private-media joined restore, matching media object and metadata reference counts, unmodified production, valid timestamp, and canonical daily freshness threshold. Its source reader continues to check the restored receipt under `--require-paired-media`. No backup is created, recorded, forged or manually replayed. The 328 installed migration ledger, 5% free-storage gate, immutable financial census and app image/compose pin remain independently mandatory.

**Local deterministic QA:** `node --test tests/gl05aq-backup-policy.test.mjs` 2/2 PASS: a 21-hour-old but daily-policy-fresh paired marker accepted, nine stale/mismatched/forged variants rejected; `node --check` PASS; git whitespace gate PASS.

**Not a deployment certificate.** GL05AN remains unreleased unless the `/data` storage gate (at least 5% free), exact Main image, live PG schema parity, source-only diff, and all other guard checks pass. Do not bypass storage guard or switch on GL05AM financial posting. 
