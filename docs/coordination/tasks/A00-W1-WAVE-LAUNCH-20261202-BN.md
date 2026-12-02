# A00 V1 Wave-1 লঞ্চ ও গেট বেসলাইন — ২০২৬-১২-০২

## বেস ও রিমোট

- Wave-1 base SHA: `3432609e094840edf4fa01d60df37a6544ad03f4`
- `origin/main`: `5e42f9ee353a39eb68c119e91d8b1381dfb44c38`
- candidate `origin/main` থেকে 28 commit ahead, 0 behind।
- Canonical repository: `rahmatullahboss/ozzyl-billing-saas`।
- Host: Linux `pcare`; disposable PostgreSQL 18 container `ozzyl-billing-local-postgres-1` (`127.0.0.1:55492`)।
- Generic `CI=1` আছে, কিন্তু hosted-runner marker নেই। শুধু guarded `scripts/local-ci.mjs` দিয়ে QA চলবে; নিজে হাতে `unset CI` নিষিদ্ধ।

## Worktree ও ownership

| Agent | Worktree | Branch | মালিকানা |
|---|---|---|---|
| A | `/data/pos/a00-w1-agent-a-pg247-rollback` | `task/a00-w1-pg247-rollback-20261202` | tracked-mixed test wiring; `scripts/a00-v1-231-g16-tracked-mixed-nonstock-qa.mjs`, `scripts/a3-232-g16-business-qa.mjs`, `scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs`, `scripts/agent-a-sealed-sales-pg18-qa.ts`, `scripts/a00-g16-salvage-commit-ack-*.mjs` এবং নিজের handoff |
| B | `/data/pos/a00-w1-agent-b-v1-gap` | `task/a00-w1-v1-gap-20261202` | non-shared V1 gap code/tests এবং নিজের handoff |
| C | `/data/pos/a00-w1-agent-c-migration-cp88` | `task/a00-w1-migration-cp88-20261202` | read-only migration/CP88 audit scripts/docs এবং নিজের handoff |
| A00 | `/data/pos/a00-w2-integration-20261202` | `task/a00-v1-integration-20261202` | shared files, `src/migration-manifest.ts`, numbered SQL, migration numbering, ledger, integration freeze |

## নিষিদ্ধ (সব agent)

- CI guard bypass, hosted CI, force-push, history rewrite।
- অননুমোদিত SQL apply/admission বা migration numbering পরিবর্তন।
- Live merchant data, production feature flag, production backup/restore।
- অন্য agent-এর worktree/edit।
- SMS live provider চালু করা।
- Assertion/feature flag দুর্বল করা বা test skip করা।

## ৩৪৩২৬০৯ই-এর verified baseline

- Local CI run `2026-12-02T09-57-47-919Z-3691015`: overall `FAIL`।
- PG247 targeted original Pharmacy 16-case step: `PASS` (একটি PG247 application সহ)।
- Integrated A00 PG247/PG248 step: `FAIL` — `tracked-mixed` successor-এ
  `AGENT6_G16_FULL_232_AUTHENTICATED_FAIL AssertionError: Real original PG18 precommit process death and rollback missing`।
- ওই child output-এ `A00_G16_REAL_PROCESS_SIGKILL_PRECOMMIT_ROLLBACK_PASS`, `A00_G16_REAL_PROCESS_SIGKILL_AFTER_COMMIT_ACK_PASS`, `AGENT_A_TRACKED_NONSTOCK_RESTORE_PASS` অনুপস্থিত।
- `serial-partial`, `paid-partial`, `nonstock-disposal`, `immediate-mixed` PASS; `sealed-transfer` পর্যন্ত পৌঁছায়নি।
- PG247/PG248 patch marker গুলো উপস্থিত:
  `A00_PG247_SERIAL_COMPAT_QA_PATCH_APPLIED_PASS`,
  `A00_PG248_SERIAL_TRUSTED_WRITER_QA_PATCH_APPLIED_PASS`,
  `A00_PG248_VALID_WARRANTY_NESTED_WRAPPER_PASS`।
- Evidence: `logs/local-ci/2026-12-02T09-57-47-919Z-3691015/run.log`, `state.json`।

## স্বাধীন read-only প্রমাণ (A00, ২০২৬-১২-০২)

- `npm run release:v1:live-lineage:check` → `LOCAL_CANONICAL_LINEAGE_MATCH`; 72 raw rows, SHA-256 `926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7`, 87 registered, 145 review-only (মোট 232)। `productionSqlAuthorized=false`, `releaseReady=false`।
- `npm run release:v1:backup:check` → `FRESH_DB_MEDIA_RESTORE_MARKER`; latest marker `2026-12-02T03:25:01.296Z`; DB+private-media joined restore marker বিদ্যমান; production পরিবর্তন হয়নি।
- `npm run release:v1:admission:check` → `A00_V1_232_OWNER_AND_INDEPENDENT_REVIEW_HOLD`; installed snapshot `STALE_OR_INVALID_OBSERVATION`; `productionSqlAuthorized=false`।
- Local app health: `127.0.0.1:18788/api/health=200`, `/api/ready=200` (image `ozzyl-billing:candidate-31d8e757`)। এটি release admission নয়।

## Release blocker বেসলাইন

| Gate | অবস্থা | প্রয়োজনীয় owner/access |
|---|---|---|
| A2 migration admission | HOLD / NOT ADMITTED | 232 review packet-এর owner admission; 145 proposed SQL অননুমোদিত |
| A6 whole-V1 verdict | NO-GO / HOLD | frozen SHA-তে independent A6 পুনর্মূল্যায়ন |
| CP88 R2 restore | BLOCKED | অনুমোদিত read-only R2/backup artifact + key + isolated restore authorization |
| Android device/hardware | BLOCKED | Android 10/API 29 device, POS58/POS80, USB OTG/printer, merchant UAT |
| Owner release signing | BLOCKED | `OZZYL_RELEASE_KEYSTORE`, `OZZYL_RELEASE_KEYSTORE_PASSWORD` owner custody |
| Exact-SHA final sign-off | PENDING | freeze/merge-এর পর local+pushed SHA match ও A2/A6 একই SHA-তে verdict |

## Wave-1 exit criteria

1. Agent A: tracked-mixed pre/post-COMMIT real-process kill rollback ও exactly-once প্রমাণ; PG247 16-case regression অপরিবর্তিত।
2. Agent B: canonical writer reuse সহ gap matrix; শুধু প্রমাণিত non-shared defect fix; shared-file patch A00-কে handoff।
3. Agent C: 72/87/232/234 reconciliation, সাতটি historical SQL-এর byte/successor verdict, CP88-এর exact blocker।
4. A00: qualified patch only integrate; frozen SHA-তে affected profile তারপর full relevant suite; local/published SHA match।

এই ডকুমেন্ট launch baseline; কোনো gate PASS declare করে না।
