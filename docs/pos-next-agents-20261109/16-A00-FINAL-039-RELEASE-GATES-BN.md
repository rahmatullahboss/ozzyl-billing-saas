# A00 — Ozzyl Billing 039 Final-SHA Regression, Production Ledger & Backup Readiness

**Date:** 2026-11-10 (Asia/Dhaka)
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**EXACT TESTED PRODUCT SOURCE SHA:** `793b38b99362e08629e9afe7e7357e5c5c49d308`
**Nonproduction branch:** `integration/pos-039-domain-parity-20261110`
**Branch parent:** reviewed 038 security fix, Supplier Paid Return 039, Agent01/Agent02 QA, stronger Agent04 BigInt full historical ledger validation.

## 1. Final exact-SHA full matrix independently executed by Coordinator A00

Ran all discovered `tests/*.test.ts` and `browser-tests/*.spec.ts`, with a new A00 coordinator launcher that delegates to the existing secured Agent01 disposable PostgreSQL 18 runner, keeps rate limits intact, serializes heavy PG work under `/data/pos/.pos-next-pg18-heavy-qa.lock` and uses **separate** log directory `/data/pos/a00-039-final-qa-793b38b99362`. Every subrun created its own random `ozzyl_r08_qa_<16 hex>` database plus restricted cash-refund executor LOGIN, and removed its own objects in `finally`.

| Final SHA gate | Discovered files | Isolated batches | Cases | PASS | FAIL | SKIP |
|---|---:|---:|---:|---:|---:|---:|
| Native/backend | **73** | **37/37** | **300** | **295** | **0** | **5** |
| Browser Playwright | **44** | **22/22** | **81** | **81** | **0** | **0** |

All batches did **35 migration clean apply + 35 replay skip** on their own disposable database. `scripts/a00-compile-final-regression-evidence.mjs` verified every batch summary, exact SHA, no duplicates or missing batches and correct totals; its committed machine-readable evidence is `docs/pos-next-agents-20261109/a00-039-final-regression-summary.json`. No pre-integration Agent01 results were substituted for this new exact-SHA run.

**Five Native SKIPs were not rewritten as PASS.** To verify their specialized coverage, A00 executed additional *separate* isolated test invocations:
- R10 specialized orchestrator on the allowed local QA root: nested R06 audit **3/3 PASS**, R02 media **5/5 PASS**, R09 tax **11/11 PASS**.
- R10 Chrome opt-in: three local browser cases **3/3 PASS** (responsive checkout and two mocked BLE printer scenarios).
- Dedicated weighted-stock gate: native **14/14 PASS** plus Chrome measured checkout **1/1 PASS**, both owned databases dropped.
- First erroneous attempt to run the R10 specialized suite inside Agent01's outer randomized database was correctly rejected by that suite's strict source guard. The intended root-local test-orchestrator invocation then PASSed. This is a documented QA setup mismatch, **not** a failing business assertion; do not delete original failure evidence.

Focused post-parity Supplier/PG18 tests previously run on this same exact source: 35 migration apply/replay, **66/66 PASS** native financial/tenant/security checks, **2/2 PASS** supplier browser specs, TypeScript and Fastify/React build PASS. Final `npm audit --omit=dev --audit-level=high`: **0 vulnerabilities**.

## 2. Running production Docker migration ledger — READ ONLY, no schema change

A00 used `scripts/a00-inspect-deployed-ledger-readonly.mjs`: first checked Docker container `ozzyl-billing-postgres-1` belongs to compose project `ozzyl-billing`, then executed **only `BEGIN TRANSACTION READ ONLY`, SELECT filename/checksum, ROLLBACK** against that container's `ozzyl_billing` database.

**Actual verified evidence:**
- Running production ledger: **27 recorded of 35 canonical manifest migrations**.
- All 27 source filename/checksum pairs **MATCH** and form an exact prefix. No unknown migration, checksum mismatch or ledger gap.
- `031_label_print_preferences.sql`: **RECORDED, matching SHA256**.
- `032` through `039`: **all 8 NOT RECORDED**, including both security-corrected `038` and paid Supplier Return `039`. Thus no old 038/039 checksum in this **specific known running Docker database**. This does not certify uninspected external replicas, snapshots or customer environments.
- Separate default local development database `ozzyl_billing`: 23 recorded / 35 manifest, 12 pending; `031`/`038`/`039` not recorded; no unknowns or altered checksums.

**No production migration or write was run.** In particular `032–039` were NOT applied to the running shop DB.

## 3. Fresh encrypted R2 PostgreSQL + private-media backup marker

Read only `/data/pos/ozzyl-billing-production/logs/offsite-backup.log` using the checked parser `scripts/a00-audit-backup-freshness-readonly.mjs`. The initial parser accepted only the older `isolated PostgreSQL RESTORE PASS` log grammar and incorrectly called this log stale. A00 inspected the sanitized log format, fixed the parser to accept the current **`PostgreSQL RESTORE PASS; MEDIA RESTORE PASS`** grammar, and reran. **The initial stale result was a parser false alarm, not an observed backup failure.**

Actual current verified marker:
- `status: FRESH_DB_MEDIA_RESTORE_MARKER`.
- **2026-11-10T03:25:01.307Z** scheduled encrypted private R2 archive report.
- R2 download SHA/checksum **MATCH**, isolated PostgreSQL **RESTORE PASS**, private-media **RESTORE PASS**.
- **1 restored media object + 1 active DB metadata reference**, and the source log was updated 2026-11-10T03:25:23Z.
- This is a **verified operational log attestation** from the already-run production backup job, not an independently initiated R2 restore or decryption in A00's test worktree. No real customer/media bytes, R2 encryption key or product media were copied into the QA worktree.

The existing script for the current backup should remain scheduled/healthy. A00 additionally checked the latest logged encrypted archive's expected local backup directory (the production environment specifies `BILLING_BACKUP_DIR=backups/production`); the **exact latest archive was not locally present**. That is not contradictory to R2 upload/download/restore success, but it prevents a new local independent restore rehearsal without a separately authorized, controlled private R2 retrieval. **No archive or key was retrieved/decrypted during this review.** An authorized sanitized real-production historical-data **032–039 upgrade rehearsal against a restored copy** is a distinct step; the backup success itself does not prove the new migrations safely apply to real populated shop history.

## 4. Production GO/HOLD

| Release gate | Status |
|---|---|
| Exact final-sha Native + Browser QA | **PASS** |
| 039 Owner/Cashier financial/security targeted PG18 QA | **PASS** |
| Running Docker production migration ledger prefix & checksums | **PASS (read-only, scoped)** |
| Fresh encrypted private R2 PostgreSQL + media restore operational marker | **PASS (log-based evidence)** |
| New 032–039 migration on an **authorized, sanitized restored production snapshot** with source/stock/cash integrity comparison | **NOT EXECUTED / HOLD** |
| Dedicated production restricted 038 executor credential: least privilege, secret segregation, operational fallback/monitoring | **NOT CERTIFIED / HOLD** |
| Physical merchant drawer/58/80 printer/38mm label/first barcode scan/witness | **NOT TESTED / HOLD** |
| Live deployment / main merge / production data writes | **NONE / NO-GO** |

**Next action:** Obtain/process an explicitly authorized sanitized restored-production database copy and rehearse sequential migrations 032–039 with before/after immutable finance/stock/tenant fingerprints, plus witnessed physical-device UAT and dedicated executor secret preflight. If either cannot be done, report the blocker rather than silently deploying.

**DECISION: FINAL-SHA SOFTWARE QA COMPLETE; KNOWN RUNNING PRODUCTION LEDGER AND DAILY BACKUP MARKER VERIFIED; PRODUCTION RELEASE HOLD.**
