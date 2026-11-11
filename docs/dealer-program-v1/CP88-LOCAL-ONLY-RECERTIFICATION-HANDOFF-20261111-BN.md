# CP88 — Local-only recovery recertification handoff (11 November 2026)

**Project:** Ozzyl Billing · **owner:** CP88 backup/recovery · **scope:** read-only source QA and independent encrypted PostgreSQL + private media restore. This note is an operational handoff, **not** a production recovery certificate, deployment approval, or claim that the most recent R2 object was restored.

## Canonical source and change

The CP88 recovery source is already integrated (original squash commit `6e7bd54c197f5f69d62b135318392dc5d2a92da3`). The subsequent implementation and Android/Dark Mode source changes must be tested against the **actual current `origin/main` SHA**, never the historical CP88 test SHA.

The owner policy in `AGENTS.md` and `docs/GITHUB-FIRST-LOCAL-QA-AGENTS-20261108.md` explicitly prohibits GitHub Actions/CI tests. This reconciliation removes the legacy CP88 GitHub Actions workflow and supplies a local-only guard test. **Do not recreate hosted CI, disable guard checks, route credentials to cloud runners, or run this under a wrapper that injects `CI`.**

## Confirmed results versus pending evidence

- Historical isolated read-only R2 DB+media restore: **PASS only for the 2026-11-10 11:04 UTC database and 11:04:56 UTC media pair**, as documented in `CP88-CURRENT-MAIN-PAIRED-R2-DB-MEDIA-RESTORE-QA-20261111-BN.md`. The restored real WebP was 44,198 bytes (1 object). This is historical **exact-SHA** evidence.
- Original post-merge verification at source `076a54e050eb54cff03655603325c0d7272e0a4c`: CP88 **11/11**, CP80 **6/6**, operations **18/18** and TypeScript/Vite/Fastify build **PASS**. The real R2 script was intentionally blocked by the `CI=1` guard, before any remote backup access. This does **not** certify the latest media/database pair.
- The later source `457d1dc4cf12e7a651cef2551956fc27fb694ea1` incorporates Android maintenance documentation. The latest recovery SHA and newest R2 backup must be rechecked at execution time.
- **Recovery recertification remains HOLD** until the successful local-only R2 output is independently captured for the same exact clean SHA. A source merge is not a production rollout.

## Authorized local operator procedure (non-CI shell only)

1. On the **trusted authorized Ozzyl production-server host**, use the existing local Git checkout; verify that `origin/main` is current and check out its exact commit to a separate clean working directory. Do not overwrite other agents' worktrees or production source.
2. Confirm the shell is genuinely **not a CI/cloud wrapper**. Do **not** unset or spoof a genuine `CI`/`GITHUB_ACTIONS` environment to bypass a protection. If either variable is present from the execution platform, use an authorized direct non-CI local session instead; otherwise record **HOLD**.
3. Run the existing offline tests, then use the exact 40-character `git rev-parse HEAD` as the expected SHA. The working tree must be clean.
4. The already-approved script requires the protected local production configuration symlink, private backup log and protected credentials. Keep these on the host; **never print, paste or commit** credentials, encrypted backup bytes, sensitive records or full logs.
5. From the clean checkout, **in that genuinely non-CI local session only**, run:

```bash
node --test tests/cp88-current-main-namespace.test.mjs tests/cp88-media-restore-evidence.test.mjs tests/cp88-local-only-guard.test.mjs
CP88_R2_QA_READONLY=YES CP88_EXPECTED_SHA="$(git rev-parse HEAD)" \
  node --env-file=/data/pos/ozzyl-billing-production/.env.production \
  scripts/cp88-r2-joined-media-restore-qa.mjs
```

6. The recovery script itself enforces the exact clean SHA, a recent successful paired backup marker, unique media archive pairing, encrypted R2 **GET only**, disposable PostgreSQL restore, current 51-entry migration ledger/checksums, zero migration replay, finance/RLS/tenant checks, media object count, real WebP bytes written to private scratch and re-read for SHA-256, followed by cleanup. **Any missing gate is a HOLD**, not a skipped PASS.
7. Record only the script's sanitized final JSON evidence: exact source SHA, database/media archive timestamps and pairing gap, migration/replay counts, RLS/ACL/finance flags, WebP byte count, DB/media SHA parity and explicit no-production-write flags. Require `status=CP88_INDEPENDENT_DB_MEDIA_R2_RESTORE_PASS`, `productionDatabaseMutated=false`, `productionMediaModified=false`, `productionGO=false`; otherwise leave certification on HOLD.
8. Production migrations, payout, consent campaign activation, backup deletion, retention changes, live media rewrites and deployment remain **separate approvals/gates**. This procedure does none of them.

## Local-only QA commands for source integration

```bash
node --test tests/cp88-current-main-namespace.test.mjs tests/cp88-media-restore-evidence.test.mjs tests/cp88-local-only-guard.test.mjs
node --import tsx --test tests/cp80-forward-only-migrations.test.ts
npm run test:ops
npm run build
```

These commands are offline / local verification, **not** a replacement for the latest encrypted offsite R2 restore. The test `cp88-local-only-guard.test.mjs` asserts hosted execution fails **before** protected config or R2 access. No application/SQL runtime behavior was modified in this cleanup.
