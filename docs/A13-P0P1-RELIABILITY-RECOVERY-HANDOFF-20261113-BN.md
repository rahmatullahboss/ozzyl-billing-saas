# Ozzyl Billing Agent 13 — F6 + G20 Reliability/Recovery handoff
**Date:** 2026-11-13 (Asia/Dhaka). **Implementer:** A13. **Final integration/release owner:** A00.
**Branch:** `task/agent13-reliability-recovery-20261113`. **Base:** `ffe6eeec4b20331bd78aa0438eb31c5c2455e3e7` (canonical main at branch creation).
**Code / new PG18 runner candidate:** `14464b8eb03d27fa4e22a22d9403c26f43cc700c` (before this docs-only commit).
**Release disposition:** code candidate with local source QA; **PG18 physical socket-fault, fresh R2 restore, PITR and full RTO NOT CERTIFIED. No production deployment.**

## 1. Existing capability reused / implementation delta
- Reused existing Fastify/PostgreSQL `scopedTx`, `idempotency_keys`, invoice, payment, audit and stock posting. No new financial writer, no schema migration, no second checkout/service. The existing distinct credential for coupon financial receipt posting was preserved.
- `src/db.ts`, `src/db-transaction-policy.ts`: 5s pool acquisition, 30s write statement, 45s read-only report statement, 5s lock wait, 60s idle-in-transaction, all PostgreSQL GUCs transaction-local. Unhealthy pooled connections discarded; idle-client errors no longer become uncaught `pg.Pool` events. No automatic financial retry or rollback on lost COMMIT acknowledgement.
- `src/g11-coupon-checkout-db.ts`: the optional, separately authorized coupon financial connection has the same bounded failure semantics; privilege and role grant proofs are unchanged.
- `src/app.ts`: HTTP 409 non-cacheable `DB_COMMIT_OUTCOME_UNKNOWN` is explicit, not false rollback/failed/success. New **GET /api/shops/:shopId/bills/request-status/:requestKey** is logged-in actor+tenant scoped and read-only: joins that actor's original `post_bill_<userId>` idempotency response to an actual owned invoice. `COMMITTED` requires a stored matching receipt **and** invoice; `UNRESOLVED` means no verified persisted status and **never** authorizes a new idempotency key. Returns `Cache-Control: no-store`. Historical reversal/void does not undo proof of original COMMIT.
- GET status response is `{state:'COMMITTED',billId,currentBillStatus,retryPolicy:'NO_NEW_POST'}` or `{state:'UNRESOLVED',retryPolicy:'ORIGINAL_KEY_AND_IDENTICAL_BODY_ONLY'}`. The caller must preserve the **same original request key AND byte-equivalent canonical POST body**, or refrain from POST and escalate; a changed body is rejected by the existing ledger. GET status is not a proof that an absent row was rolled back. No client is automatically re-submitted.
- `scripts/agent13-f6-pg18-qa.mjs` is adapted to current **61-migration manifest through 065**, asserts clean SHA, non-CI opt-in, isolated PG18 tmpfs and loopback, migration checksums/replay, FORCE RLS, 55P03/57014, an ACK-loss injection *after an actual committed synthetic evidence record*, concurrent same-key replay, changed-key-body rejection, two-shop probe RLS and pool exhaustion. **The added PG18 cases are source only, not executed in this environment.** It explicitly reports `unknownCommitNetworkFailureInjected:false`: a deterministic post-COMMIT simulated loss is NOT a real TCP-interruption certificate. The QA probe is isolated; it is not a canonical invoice/refund post.

## 2. Fresh checks and exact scope
| Command / verification | Result | Notes |
|---|---|---|
| `node --import tsx --test tests/db-transaction-policy.test.ts tests/db-transaction-failure.test.ts tests/db-transaction-http-uncertain.test.ts tests/bill-recovery-policy.test.ts tests/agent13-f6-pg18-runner-policy.test.ts` | **16 PASS, 0 FAIL** at `a0763019f610231da2cf5e1dc119ebbe0a7e86f8` | Unit/HTTP injection + runner safety; not actual PG |
| `node --import tsx --test scripts/agent13-f6-checkout-replay-browser.mjs` | **2 PASS, 0 FAIL** at `a0763019...` | Mocked Chromium HTTP 409 + transport abort; same original key/body |
| `npm run typecheck` | **PASS** at `d1af7d7eef3c2fff9266550dde25f0452cfed578` | No TS code changes after `a0763019` |
| `npm run build` | **PASS** at `a0763019...` | Vite/API, nonfatal bundle warning |
| `npm run test:ops` | **18 PASS, 0 FAIL** at `d1af7d7...` | Synthetic backup/watchdog/capacity, not fresh R2 restore |
| Migration/finance/report unit suite | **14 PASS, 0 FAIL, 2 SKIP** at `a0763019...` | F5 real PG + F3 concurrent PG skipped |
| `node --import tsx --test tests/cp88-media-restore-evidence.test.mjs tests/cp88-current-main-namespace.test.mjs` | **11 PASS, 0 FAIL** at `90d640638087bcb4a07e2d2a11d8fad6209d8267` | Integrity/restore-source checks only, not actual fresh R2 read |
| Actual `A13_F6_PG_QA_LOCAL_ONLY=YES A13_F6_EXPECTED_SHA=a0763019... node --import tsx scripts/agent13-f6-pg18-qa.mjs` | **BLOCKED before Docker/PG creation** | `A13_F6_DISPOSABLE_LOCAL_OPT_IN_REQUIRED`: the connector's CI environment is prohibited. No bypass applied. |

**Important:** The latest PG18 synthetic failure-injection addition and runner policy change were committed **after** the earlier focused testing. Only source/static checks may be cited for that addition until the exact final SHA is re-executed in a genuinely authorized non-CI PG18 environment.

## 3. G20 encrypted paired backup and independent verification
Reuse without duplicating infrastructure:
- `scripts/backup-offsite.mjs`: encrypted pg_dump → private R2 write → download/hash → isolated DB restore; with configured media, invokes `scripts/backup-media-offsite.mjs` for independently hashed, encrypted non-public media archive and paired restore marker.
- `scripts/cp88-r2-joined-media-restore-qa.mjs`: independent **read-only R2 GET/list** from verified DB+media pair, decrypt/restore into disposable environment, verify 61-entry historical prefix / migrations as applicable, actual private WebP bytes, metadata reference digests, financial baselines, grants/FORCE RLS; no production PUT/DELETE/schema writes.
- `scripts/backup-watchdog.mjs`, `scripts/a00-audit-backup-freshness-readonly.mjs`, `scripts/storage-preflight.mjs`: backup freshness, integrity markers and capacity. Do not substitute a marker for a new independent restore.
- Historical CP88 on 2026-11-11 had one independent paired restore PASS; this **does not** certify 2026-11-13 code, current production backup freshness, continuous PITR or measured RTO.

A00 operator gate on a clean, SHA-pinned, approved **non-CI** read-only recovery machine:
1. Verify connected production identifier, encryption key custody and R2-only GET/list privilege; record archive object keys, ciphertext SHA-256, DB+media snapshot UTC timestamps and key ID without revealing key values.
2. Run `CP88_R2_QA_READONLY=YES CP88_EXPECTED_SHA=<EXACT_CLEAN_SHA> node --env-file=<APPROVED_PRODUCTION_READONLY_ENV> scripts/cp88-r2-joined-media-restore-qa.mjs`; enforce its config/label/cleanup protections. Never change production data or publish media.
3. In independent restored DB: exact canonical migration prefix/checksum; row-level grants, app vs Owner vs refund/coupon writer; duplicate ledger key negative test; original invoice/payment/refund/stock/audit fingerprints, 2-shop access, media key/hash and real private-file bytes. Attach **actual timestamps and redacted certificate**.
4. Re-test application readiness and actual authorized cashier/Owner sessions against the **isolated restored copy**. Without that, a component restore duration is not an end-to-end RTO.

## 4. PITR feasibility, RPO and RTO — truthful status
- The last recorded G20 **read-only** production observation (2026-11-11): PostgreSQL 18.6, `wal_level=replica`, `archive_mode=off`, no physical replication slot. **Continuous WAL archiving/PITR was NOT operational at that observation.** Reprobe without mutation before any future decision.
- Encrypted *logical* DB + media archive alone is a point snapshot, not PostgreSQL time-target recovery. To enable PITR: separately approve numerical RPO/RTO; implement a compatible **encrypted physical base backup** + continuous ordered encrypted authenticated WAL archive with encrypted offsite immutable retention; independent key storage and key-rotation test, archive failure alarm/lag monitoring, `restore_command`, and multiple **actual** `recovery_target_time` restores in isolated PG18 with DB/media parity + finance/RLS checks. Only then propose production archive mode change/restart, with config rollback and capacity budget.
- **Observed recovery-point timestamp:** must come from the *new* certified paired DB+media run, not this document. **RPO achieved:** not measured/approved. A single daily logical backup can risk close to 24h or more if stale. `45min` backup alert grace is not an RPO guarantee. **RTO achieved:** not measured/approved. Record from incident/restore start through verified app login/receipt after a full drill; component-only restore timings must be labelled incomplete.
- No live `archive_mode`, `archive_command`, WAL, replication slot, R2 object or production DB was modified by A13.

## 5. Deployment and failback instructions for A00
1. Coordinate A12 effective auth sessions, A09 coupon writer and other active `src/app.ts`/financial writers. Compare candidate with **latest main**, inspect the exact diff, no force push, and re-run tests at exact combined SHA. Candidate has no A13 SQL; do not add migration number. Canonical 065 release decision is separate.
2. Before deploy, require fresh encrypted **DB+private-media paired archive and independent read-back/restore**, immutable checksum ledger, role/RLS, verified signing/evidence and approved maintenance window. Pin previous production image digest, source SHA, actual schema version and app config; define compatibility for prior Android clients.
3. Enable limited canary; check `/api/ready`, authenticated Owner/Cashier, two-shop 403, normal bill & repeat with original idempotency key, no duplicate payment/stock/audit, coupon-off and coupon-on under approved existing credentials, refund, reports and pool latency/timeout under concurrent load. Observe 409 rate, 5xx, DB pool queue, locks and backup watchdog. Use only authorized isolated UAT for financial fault injection.
4. **App-only failback:** if migration/schema remains compatible, restore the **pinned previous app image** through the existing controlled Docker release procedure, keeping the current financial database and newer committed events intact. Do **not** restore an older DB over newer posted money.
5. If a schema or finance-contract change makes rollback incompatible, freeze writes, preserve incident DB+media+WAL, reconcile all uncertain request keys and financial ledgers, and have A00 approve a forward repair or disaster-recovery process. Do not run destructive down-migrations, re-issue refunds, mutate old receipts or blindly replay POSTs.
6. Without a completed current-SHA PG18 real transport-fault test, current paired restore, security/effective-role verification, realistic RPO/RTO and approved rollback rehearsal, **MAIN MERGE / PRODUCTION DEPLOY: NO-GO**.

**Source changes only.** No actual production migration, PostgreSQL live config, R2 upload/delete, payout/refund, image rollback, GitHub main merge or production deployment was performed by A13.
