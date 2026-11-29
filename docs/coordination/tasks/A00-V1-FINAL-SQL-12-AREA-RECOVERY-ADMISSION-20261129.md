# A00 — Exact-source V1 release gate reconciliation (final 2026-11-29 readback)

**Canonical code/source QA freeze:** `fdd5ce25521d7735e0d8ac60416a5e46b1f4afc2` on verified GitHub Main. This commit includes A00 original authenticated 232-schema process-death and approved-poster wrong-session negatives. It is NOT a qualified deployment release. The compared `src/`, `sql/`, `web/`, `shared/`, `android/` and `Dockerfile.pilot` source tree is unchanged from `41c318ade4f84894dd54f41f8f8e325c68b3e2ba`.

**Previously integrated work:** `e1ea807a` historical sealed event-target admission, `a668878d` original Pharmacy PURCHASE sidecar admission, `58cf7a84` seven-SQL and 12-area matrix, `9c927cd8` actual OS SIGKILL precommit/postack tests, `fdd5ce25` wrong-session approved SQL role Serial evidence rejection. Source checkout clean; no old commit cherry-picked twice.

## New exact-code acceptance delta

Original authenticated Fastify + PostgreSQL 18 `tracked-mixed` fixture at `fdd5ce25`, executed on A00 and **again** in separate A2 clean checkout:

```sh
NODE_ENV=test A00_FORGED_COMPLETE_APPROVED_PRINCIPAL_QA=YES A00_G16_COMMIT_ACK_KILL_QA=YES node scripts/a3-232-g16-business-qa.mjs tracked-mixed
```

Both **exit 0**, original source-owned **3/3** with 232 review-only schema and disposable cleanup. Required true receipts:
- Approved-role incomplete deferred mixed partition denied **23514**, 20-table content hash parity.
- Generic app SQL cannot `SET ROLE` trusted bill poster (**42501**).
- Schema-owner **SET ROLE** approved poster with authentic original-looking partial header/line cannot manufacture original Serial evidence from an untrusted `session_user`: denied by actual SQL **42501** on first evidence INSERT, 20-table rollback.
- Independent Fastify child OS **SIGKILL before COMMIT** rolls back 20 original Finance/Stock/Serial/Custody/COGS/Idempotency/Audit row hashes and leaves no key.
- New Fastify child OS **SIGKILL after PG18 COMMIT acknowledgement**, before HTTP response: original new app replays same key **200**, `replayed=true`, identical `eventId`/`stockMovementId` and original COGS; distinct key and mutated same key **409**, no duplicate refunds/payments/stock/location/Serial/COGS/audit/idempotency.
- No true PostgreSQL server crash during in-flight COMMIT, WAL recovery, live encrypted R2 restore, imported customer legacy anomalies or compromised complete SECURITY DEFINER event graph is claimed.

Details: `A00-PG232-ORIGINAL-FASTIFY-PROCESS-SIGKILL-COMMIT-20261129.md` and `A00-PG232-APPROVED-POSTER-WRONG-SESSION-ORIGINAL-SERIAL-20261129.md`. Original cross-tenant SQL and signed wrong-event negatives, 10 pack + 10 Pharmacy historical anomaly detector coverage, 232 catalog, original GRN 500 vs WAC 543, 103-old-table live clone, 160 rollback/replay are unchanged-source evidence reused, not falsely described as fresh new A2 final certification.

## Seven excluded original SQL alternatives

The unnumbered original SQL files below are **excluded** from pinned 145 proposed migrations. For the exact original→effective successor, invariants and positive/negative receipts, see `A00-PG232-EXACT-MAIN-SEVEN-SQL-12-AREA-V1-ACCEPTANCE-20261129.md` and `A00-232-SEVEN-SQL-SEMANTIC-DISPOSITION-DELTA-20261129.md`.

| Omitted original SQL | Effective # / function or constraint | Verified narrow technical scope | Genuine independent A2 overall |
| --- | --- | --- | --- |
| `a00_sealed_loose_return_compat_UNNUMBERED.sql` | #138 `g16_restore_original_full_tracked_return` | original mixed full-return 11/11, distinct-key 201/409, pack 10 synthetic corruption detection | **HOLD** authentic corrupted imported origin and full issuer path |
| `agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED.sql` | #202 `cogs_record_stock_movement` | original Pharmacy 8/8 GRN acquisition 500 vs WAC 543; 10 historical synthetic cost anomalies | **HOLD** genuine imported ambiguous cost, supplier-return/salvage full path |
| `serial_p0_g16_exact_partial_return_UNNUMBERED.sql` | #191 `g16_serial_combined_partial_line_complete`, deferred guards | original Serial 14/14, signed same-XID negative, approved incomplete deferred 23514, wrong-session SQL 42501 | **HOLD** malicious complete trusted definer event graph |
| `serial_p0_g16_nonstock_disposition_UNNUMBERED.sql` | #142/#187/#191 `g16_serial_nonstock_disposition` | original 14/14; cross-tenant genuine original event SQL 23514, same-shop wrong event rejected | **HOLD** imported origin and compromised privileged writer |
| `serial_p0_joint_nonstock_disposition_UNNUMBERED.sql` | #191 `g16_restore_nonstock_tracked_serial` | original 3/3; 20-table exactly-once; real precommit & postack child SIGKILL, same/different-key replay | **HOLD** PostgreSQL in-flight COMMIT crash and encrypted restore/failback |
| `serial_p0_joint_partial_nonstock_UNNUMBERED.sql` | #191 `g16_partial_mixed_return_complete` (initially deferred) | original mixed 3/3, 20-ledger original rollback, principal and deferred constraints | **HOLD** fully fabricated yet complete privileged source-event graph |
| `serial_p0_sealed_sale_custody_UNNUMBERED.sql` | #124/#138/#191 `electronics_pack_metadata_guard` | original sealed transfer 3/3, direct PG metadata rejects, 10 synthetic import anomalies | **HOLD** authentic old detached packs and merchant physical stock |

The final disposable PG18 `pg_catalog` catalog checker previously verified seven effective function/trigger owners, `SECURITY DEFINER`, execute ACL, 2 initially deferred partial-return constraints and two metadata guard installations; 87→231→232 late-failure atomic rollback/checksum preservation/replay PASS. These do NOT by themselves certify the semantic equivalence of omitted original SQL.

**Genuine A2:** separate clean checkout has exact `fdd5ce25` executable QA PASS for changed original negative/crash scope. A2 prior independent **overall SQL admission HOLD**, source-review agent timeout/no verdict; cannot be called overall PASS. **Genuine A6:** older 12-area independent pre-certification **NO-GO**, no new exact immutable release GO; A00 self-assessment cannot substitute.

## 12-area V1 matrix — web applicability is not device exclusion

| ID | Area | Existing scoped evidence | Mandatory final release |
| --- | --- | --- | --- |
| 01 | Checkout/invoice/collections/handover | existing original Fastify PG18 receipts, unchanged application | HOLD — final A6 exact-SHA acceptance |
| 02 | G10/G11/G16, carton/box/piece, Serial/IMEI | signed original, catalog, pack 3/3 | BLOCKED — physical merchant/G16 authority + final review |
| 03 | Branch, warehouse, Stock, Custody | original seal transfer, SQL tenant/line/serial denial | BLOCKED — merchant-witnessed stock/location count |
| 04 | Finance, GL, Cash Shift and corrections | previous original auth PG + fresh 20-table hash crash/atomicity | HOLD — independent full Finance/GL |
| 05 | Return, refund, EMI | original partial 14/14 + full 11/11, bank cash source/owner tests | HOLD — full issuer and original payout A6 |
| 06 | Funded warranty/exchange six cases | previous original synthetic PG18 6/6 | BLOCKED — real merchant/device witness |
| 07 | Authenticated cash refund | earlier authenticated synthetic PG18/Chromium | HOLD — A6 production-applicable merchant signoff |
| 08 | Pharmacy FEFO, GRN, original acquisition COGS, supplier-return | original 8/8, 500/543 separate, 10 source anomaly detection | BLOCKED — authentic historical/physical stock issuer |
| 09 | Backend/frontend | unchanged runtime source, previous focused original browser/type tests | HOLD — frozen exact-sha end-to-end independent certification |
| 10 | Android, scanner, POS58/POS80 printers, release signing | emulator/debug only | BLOCKED — Android 10 device, actual scanner, USB/Bluetooth printers, signing key custody |
| 11 | Migration, encrypted DB + media restoration | 72→232 production-derived disposable clone, 103 original table/ledger parity, 160 atomic rollback/replay | BLOCKED — forward SQL admission + actual independent R2 bytes restore/app smoke/RPO/RTO |
| 12 | Concurrency/idempotency/rollback | true OS pre/post COMMIT process deaths, original 20-table hash, 200/409 | HOLD — PG unknown-outcome crash and full independent acceptance |

Web-only software receipt applicability is separately demonstrable for tests that do not need hardware; this does **not** exclude mandatory physically activated G16/Android/merchant V1 scope, and no unverified ACTIVE flag was enabled.

## Current real Production read-only baseline — 2026-11-29

- Same Docker Compose project `ozzyl-billing`, database `ozzyl_billing`, Cloudflare tunnel/DNS unchanged. Existing running image: `ozzyl-billing:candidate-31d8e757`, digest `sha256:2a5e14a6d8f1d1b766ae900794d8147ad1eeec06ae978edccbdbcef1e7e413d1`, container healthy, HTTP health **200**.
- Current installed ledger: **72**. Exact raw ledger SHA-256: `926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7`. Canonical registry **87 registered + 145 review-only proposals = 232 eventual target**, original historical SQL and pinned proposal hashes unchanged. Offline technical reconciliation PASS; `productionSqlAuthorized:false`, admission `A00_G11_246_OWNER_AND_INDEPENDENT_REVIEW_HOLD`, `releaseReady:false`. No migration executed.
- Actual read-only repeatable-read Finance/Stock row snapshot (counts+deterministic MD5) on 2026-11-29: invoices **16** (`9cafa5fb5b100709344e0563d8f48f67`), invoice payments **16** (`ab87904d736966c8e36699c927bd0803`), refund rows **0**, stock movements **5** (`775509f0cd109e91f1c897a7b3100c07`), COGS rows **0**, audit rows **28**, catalog products **7**, idempotency rows **17**. These are read-only snapshots, **not** proof of a before/after real Production deployment. No confidential row values printed.
- Latest automatic paired encrypted R2 backup metadata: DB `2026-11-29T03:25:02.072Z`, private-media `2026-11-29T03:25:19.501Z`, gap **17s**, 1 object/ref. `independentR2BytesReFetched=false`, `decryptedRestoreReExecuted=false`, `releaseQualified=false`. Metadata is **not** independently restored bytes or current-generation RPO/RTO.
- Current POS tool execution environment: `CI=1`. The unchanged `scripts/cp88-r2-joined-media-restore-qa.mjs` requires legitimate local **non-CI** opt-in, clean exact SHA and approved protected `.env.production` + independent read-only R2 GET. All connected Remote Desktop Commander devices offline, no authorized alternate non-CI operator session; do not clear, rename or bypass `CI`. Real ADB device list empty; no physical Android10/printer/scanner or merchant witness.

## Specific external/operator requirements, not generic deployment reapproval

1. **Recovery operator:** On an owner-authorized non-CI POS host whose protected config/key custody and canonical R2 read-only access are already approved, use clean exact checked-out source and run `CP88_R2_QA_READONLY=YES CP88_EXPECTED_SHA=<verified-clean-full-HEAD-SHA> node --env-file=/data/pos/ozzyl-billing-production/.env.production scripts/cp88-r2-joined-media-restore-qa.mjs` unchanged. Verify genuine DB/private-media R2 GET bytes, ciphertext SHA-256, matching generations, decrypt, isolated PG18 restore, 72-ledger/data/media reference hash parity and authenticated restored candidate app smoke; measure RPO/RTO, repair/failback and retention/key custody. Do not create redundant backup or copy customer data to unapproved host. Report any missing permission/credential privately.
2. **Merchant/physical:** Provide actual Android 10 physical device and scanner; test both USB/Bluetooth POS58/POS80 print/retry, release-signing key custody and merchant-witnessed physical stock/location/Serial/G16 activation evidence. Emulator/mock are not PASS.
3. **Independent A2/A6:** A2 must certify **all seven** omitted SQL successor semantics and PG18 original SQL/security on a fixed SHA (not scoped role/catalog PASS), including true mismatched original, authorized issuer and imported legacy edge. A6 must certify exact immutable 12-area release GO after recovery/hardware/accounting gates. Existing standing deployment approval is sufficient **only after** all these technical gates actually PASS.

**Release decision: NO-GO / HOLD.** No live 72→232 SQL, payment/SMS activation, synthetic stock/finance write, Android signing, Docker replacement or Cloudflare/DNS change. Do not confuse Main push with Production in-place deployment.
