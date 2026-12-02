# A00 Wave-1 Agent C — Migration / CP88 Evidence Handoff (2026-12-02)

## Scope
- Worktree: `/data/pos/a00-w1-agent-c-migration-cp88`
- Branch: `task/a00-w1-migration-cp88-20261202`
- Base SHA: `3432609e094840edf4fa01d60df37a6544ad03f4`
- Mode: read-only reconciliation only. No SQL apply/admission, no manifest edit, no production access.

## 1) Migration inventory reconciliation

| Item | Value | Source | Verdict |
|---|---:|---|---|
| Installed Production raw rows | 72 | `npm run release:v1:live-lineage:check` | PASS (read-only) |
| Raw ledger SHA-256 | `926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7` | live-lineage checker | PASS |
| Registered source count | 87 | 232 manifest + live-lineage | PASS |
| Forward/proposed review count | 145 | 232 manifest `forward` | PASS |
| Canonical review package total | 232 (87+145) | `A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json` (`decision=ADMISSION_HOLD`, `productionSqlAuthorized=false`, `a00NumberReservationApproved=false`) | PASS (manifest count) |
| Temporary rehearsal package | 234 (232 + PG247/PG248) | ledger section 7; `scripts/a00-234-pg18-forward-qa.mjs` exists for temporary rehearsal only | PASS (source-level designation) |
| Admission checker | technicalReconciliationPassed=false, `STALE_OR_INVALID_OBSERVATION` | `npm run release:v1:admission:check docs/coordination/tasks/A00-BILLING-OWNER-ATTESTED-ESTATE-ROSTER-20261129.json` exit 2 | HOLD |

Notes: 72/87 are source-observed/installed lineage facts; 145/232/234 are review/rehearsal packets, not admitted production SQL.

## 2) Seven excluded historical SQL alternatives (`sql/candidates/`)

| SQL (sha256, bytes) | Intended/effective successor (ledger/A2) | Verdict | Missing evidence |
|---|---|---:|---|
| `a00_sealed_loose_return_compat_UNNUMBERED.sql` (`0dbce5ef29ab45f62b03b2d710038545343782ed5c2e60161cfc702a9e0672ca`, 47814) | #138 `serial_p0_canonical_mixed_returns` | **NOT PROVEN** | authentic imported malformed pack history; privileged complete event-chain proof |
| `agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql` (`063634539a266d9927fe793c495a975227d4e01e99fb5945a03b5945ead177fd`, 23403) | #202 pharmacy damaged supplier return / COGS provenance | **NOT PROVEN** | authentic imported damaged supplier-return/GRN history; issuer parity |
| `serial_p0_g16_exact_partial_return_UNNUMBERED.sql` (`27845e6383668b96a38042c77fa974a42083854c3e626bf9875c894818c8cdff`, 64758) | #191 tracked mixed pack return | **NOT PROVEN** | fully forged complete same-XID approved-writer graph not independently admitted |
| `serial_p0_g16_nonstock_disposition_UNNUMBERED.sql` (`8a8c9cbbc497f94f6bc40f9a2d969225487ef4b3fefa961c260ecdafff4300d7`, 7396) | #142/#187/#191 serial Nonstock disposition | **NOT PROVEN** | authentic malformed imported origin; malicious privileged event-producer evidence |
| `serial_p0_joint_nonstock_disposition_UNNUMBERED.sql` (`1ccd068002f6ddafbcc0f52fb2b5274e0dd51d1772656807e6a5cd012a8e701c`, 7959) | #191 `g16_restore_nonstock_tracked_serial` | **NOT PROVEN** | post-COMMIT replay observations are not admissible crash-boundary/historical-provenance proof |
| `serial_p0_joint_partial_nonstock_UNNUMBERED.sql` (`c9d248e4633c3722619d5e5f7a3f15f237570f6d2092e266806f8d4b9ff91220`, 47175) | #191 deferred mixed-partial/serial constraints | **NOT PROVEN** | full forged same-XID partition and admissible crash/restart evidence |
| `serial_p0_sealed_sale_custody_UNNUMBERED.sql` (`203c5c57fbaaf4706dae44bcd2e302b20f75df4cd47979ba3d095092b337d315`, 23700) | #124 sealed transfer; #138/#191 metadata/custody guards | **NOT PROVEN** | authentic imported detached/partial/malformed pack history; merchant physical count |

Effective-catalog script `scripts/a2-seven-effective-sql-catalog.mjs` exists and checks 232 effective function/trigger presence; it is **not** semantic equivalence for excluded historical alternatives.

## 3) CP88 / backup / restore

| Check | Result | Evidence |
|---|---|---|
| Backup freshness (read-only) | **PASS (marker)** | `npm run release:v1:backup:check --require-paired-media` → `FRESH_DB_MEDIA_RESTORE_MARKER`, latest `2026-12-02T03:25:01.296Z`, DB+private media joined restore marker, 34 successful markers |
| R2/restore env authorization | **BLOCKED** | `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, `R2_BUCKET`, `CP88_R2_QA_READONLY` unset in shell |
| Isolated restore execution | **NOT RUN / BLOCKED** | No approved local encrypted backup+key+restore authorization/artifact path provided in this session |
| Production impact | **NONE** | No restore/backup/upload/download initiated |

## 4) Commands run (read-only)

- `npm run release:v1:live-lineage:check` (PASS, LOCAL_CANONICAL_LINEAGE_MATCH)
- `npm run release:v1:backup:check` (PASS marker)
- `npm run release:v1:admission:check docs/coordination/tasks/A00-BILLING-OWNER-ATTESTED-ESTATE-ROSTER-20261129.json` (HOLD, exit 2)
- `node scripts/a00-v1-232-reconcile-installations-offline.mjs docs/coordination/tasks/A00-BILLING-OWNER-ATTESTED-ESTATE-ROSTER-20261129.json` (HOLD)
- sha256/wc on seven sql/candidates files

## 5) Blockers / owner action

1. **A2 admission HOLD** - fresh authorized read-only installed snapshot needed; 145 proposed SQL not admitted; owner authorization not established. Owner: A2 reviewer + Owner.
2. **Seven historical SQLs NOT PROVEN** - cannot be admitted as semantic equivalents without authentic historical data/privileged evidence listed above. Owner: A2/DBA with historical data access; no synthetic proof acceptable.
3. **CP88 actual restore BLOCKED** - needs approved R2/read-only credentials or approved encrypted backup+key+isolated restore authorization; then run isolated PG18 restore, media parity, authenticated Fastify smoke, migration rehearsal, measured RPO/RTO, failback. Owner: Ops/Owner/Security.
4. **Production SQL execution** - remains forbidden until independent admission + owner authorization. Owner: Owner.
