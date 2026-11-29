# A6 / Agent5 — Independent Whole-V1 pre-certification NO-GO (2026-11-29)

**Disposition: NO-GO / HOLD; NOT A RELEASE CERTIFICATE.**
**Review baseline:** GitHub Main `41c318ade4f84894dd54f41f8f8e325c68b3e2ba`.
**A1 reviewed SQL candidate:** `f32859225c82836322a7d5e5c4135e95ad88630e`.
**A3 tested task branch:** `bed78d5056a30fef1e4354f5032e60351ab6d3cc`.
**A00 immutable final combined SHA:** NOT PUBLISHED/NOT IDENTIFIED at this review.
**Production SQL/deploy/finance/stock writes by A6:** NONE.

## Independent test executions by A6

All execution below occurred in /data/pos/a3-finance-g16-pharmacy-qa-20261129 on the `bed78d5056a30fef1e4354f5032e60351ab6d3cc` branch, **not** on an A00 frozen final release. The A3 branch commit only adds two QA scripts and its evidence document relative to A1. Original application/SQL source matches Main by reported scope, and branch source has no release promotion.

| Command | Observed result | Evidence class |
|---|---|---|
| `npm run test:pharmacy:source` | Exit 0; 49 PASS, 0 FAIL, 0 SKIP | Source/isolated unit; not original physical merchant |
| `node --import tsx --test --test-concurrency=1 tests/cash-refund-payout-contract.test.ts tests/g16-refund-payment-allocation.test.ts tests/order-stock-concurrency.test.ts tests/g10-immutable-mus-snapshot.test.ts tests/serial-physical-pack-plan.test.ts` | Exit 0; 24 PASS, 0 FAIL, 0 SKIP | Unit/pure contract/negative cases, not final PG18 E2E |
| `npx --no-install playwright test --config browser-tests/g16-pharmacy-whole-lot.config.ts` | Exit 0; 2 PASS, 0 FAIL, 0 SKIP | **Mocked API** Chromium; `page.route` in `browser-tests/g16-pharmacy-whole-lot.spec.ts:7-19,44-55`; no real transfer |
| `npm run typecheck` | Exit 0 | TypeScript static check |
| `npm run release:v1:admission:check` | Exit 0, `technicalReconciliationPassed:true`, 87 registered + 145 proposed, 232 total, one canonical installation with 72 installed; **`admission:A00_G11_246_OWNER_AND_INDEPENDENT_REVIEW_HOLD`, `productionSqlAuthorized:false`, `ownerAuthorizationEstablished:false`** | Offline read-only file/manifest reconciliation, not approval |

**A6 newly run count:** 75 PASS / 0 FAIL / 0 SKIP across the three test commands. Do **not** add A1/A2/A3 test counts to this A6 total or imply whole V1 completion.

## Original 12-area disposition

The `Scoped evidence` column differentiates A6 fresh tests from historical reviews; `Final gate` is the release decision, not a claim that the scoped business tests failed.

| ID | Area | Scoped evidence | Final gate |
|---|---|---|---|
| 01 | POS invoice lifecycle | A3 original authenticated order/partial collection/handover 5/5 reported; A6 did not rerun this against frozen SHA | DEFERRED: immutable exact-SHA full flow |
| 02 | MUS carton/box/piece/Serial/IMEI | A6 pack/immutable source tests within 24 PASS; A3 original cases reported | BLOCKED: final cross-location physical/merchant identity acceptance |
| 03 | Branch/warehouse reconciliation | A3 original sealed transfer 3/3 reported; no A6 authenticated final PG E2E | BLOCKED: physical count, actual location-ledger gate and final integration |
| 04 | Finance, Cash Shift, GL, correction | A6 cash/G10 source negatives within 24 PASS; A3 original Fastify/PG18 Cash Shift 6/6 reported | DEFERRED: final exact-SHA finance/GL reconciliation and real settlement where applicable |
| 05 | Return/refund/exchange/EMI | A3 original-funded PG18 cases reported; A6 source checks PASS | DEFERRED: final exact-SHA original row/readback/rollback coverage |
| 06 | Six Warranty Exchange cases | Historical 6/6 original synthetic PG18 reported, not newly A6 run | DEFERRED: frozen candidate and physical witness |
| 07 | Authenticated cash refund | Historical synthetic Fastify/PG18 Chromium 1/1; A6 source tests PASS | DEFERRED: final exact-SHA authenticated payout verification |
| 08 | Pharmacy FEFO, GRN, return | **A6 49/49 source + 2/2 API-mock Chromium PASS**; A3 original PG18 8/8 reported | BLOCKED: original full user path, location count/physical operator |
| 09 | Backend/frontend regression | A6 typecheck PASS, selected tests 75 PASS | DEFERRED: affected final combined source build/E2E |
| 10 | Android | Prior 11/11 emulator + real Fastify disposable proof reviewed, not A6 physical testing | BLOCKED: Android 10, scanner, USB/BT POS58/POS80, signed APK and merchant witness |
| 11 | Migration/backup/restore | A6 offline 232 reconciliation technically PASS but admission explicitly HOLD; A1 actual production-copy 72→232 and A2 independent disposable PG evidence reviewed, not A6 reruns | BLOCKED: 145 SQL not admitted, seven semantic alternatives open, release/recovery authority |
| 12 | Concurrency/rollback/duplicate prevention | A6 source concurrency tests within 24 PASS; A2 disposable SQL rollback reported | DEFERRED: exact final PG original transaction races and negative readbacks |

## Explicit PASS / FAIL / SKIP / DEFERRED / BLOCKED classification

- **PASS (A6 newly executed):** 49 source, 24 focused unit/contract, 2 mocked Chromium, TypeScript typecheck, offline technical source reconciliation. The two historical whole-lot UI failures at old source `67a8c3e...` are **not** reproducible on the A3 branch because fixtures now include `canDispatch/canReceive/canRecoverOrigin` and a synthetic `ACTIVE/certified` branch summary. This does not show real ACTIVE enablement.
- **FAIL (A6 newly executed):** 0. No new reproducible application bug was independently established from these runs.
- **SKIP (intentional A6 scope):** full frozen-SHA PG18/authenticated/browser regression and A00 release smoke not attempted because final exact source is absent; prior unchanged scoped test receipts were read, not counted as A6 runs.
- **DEFERRED:** 01, 04, 05, 06, 07, 09, 12 until one frozen integrated source and approved schema are available.
- **BLOCKED:** 02, 03, 08, 10, 11 for physical/operator, seven SQL semantic exceptions, qualified migration permission, and final cutover prerequisites.

## Reproducible blocking findings

1. **A6-001 / CRITICAL — no A00 immutable exact integrated source SHA.** Main at review `41c318ad...`; A1 `f3285922...` and A3 `bed78d50...` are separate scope-specific commits. No final software signoff may be issued against a moving or unrelated parent. Needed: A00 posts one immutable combined SHA and manifest and final delta.
2. **A6-002 / CRITICAL — unadmitted PostgreSQL 18 forward package.** `scripts/a00-v1-232-reconcile-installations-offline.mjs:32-38,72-80` requires `ADMISSION_HOLD` and returns `productionSqlAuthorized:false`. Owner roster `docs/coordination/tasks/A00-BILLING-OWNER-ATTESTED-ESTATE-ROSTER-20261129.json:46-49` likewise has hold. Offline technical reconciliation is not SQL execution permission. A00 must reserve/approve per installation, reconcile original installed 72 vs 87 registered baseline, and confirm full original ledger/migration ownership and independent signoff.
3. **A6-003 / HIGH — seven excluded Serial/Custody/COGS alternatives unresolved.** `docs/coordination/tasks/A2-INDEPENDENT-SQL-232-ADMISSION-20261129.md:37-45` and `A1-FINAL-PG232-ADMISSION-HANDOFF-20261129.md:39-53` explicitly require wrong-original, duplicate serial, damaged/nonstock, ambiguous historic COGS, malformed sealed membership, partition/replay/rollback adversarial proof. Prior positives do not close this. Do not blindly include omitted migrations.
4. **A6-004 / CRITICAL — no real Android 10 hardware and merchant witness.** `A00-ANDROID-EMULATOR-REAL-FASTIFY-EXACT-MAIN-20261129.md:33-34` says emulator and synthetic PostgreSQL passed, but scanner/printer, signed release, physical stock count and operator acceptance were not done. Requires real device IDs, scanner/serial scans, Bluetooth/USB POS58/POS80, print/retry/no duplicate posting and signed provenance.
5. **A6-005 / CRITICAL — recovery/cutover evidence not independently applicable to frozen SHA.** `A00-REAL-PRODUCTION-COPY-232-REHEARSAL-20261129.md:47-51` establishes 103 original-data-table parity on isolated real-data clone but not paired private-media R2 recovery, restored app authenticated smoke, final snapshot RPO/RTO or postcommit rollback. Owner-attested estate and historical paired-backup receipts are not newly verified by A6. A4/A00 must provide matching existing authentic receipts for final live scope.
6. **A6-006 / HIGH — mocked whole-lot browser paths must not be called original merchant E2E.** `browser-tests/g16-pharmacy-whole-lot.spec.ts:7-19,44-55` fulfills synthetic API responses and advertises certified ACTIVE authority only in mocks. A real original route test and actual merchant inventory gate are separate prerequisites.

## Cross-agent material reviewed, not re-executed by A6

- A1: `docs/coordination/tasks/A1-FINAL-PG232-ADMISSION-HANDOFF-20261129.md`, Main `41c318ad`, candidate `f3285922`; real-data 72→232 (103 tables), clone-only rollback/ledger readback, proposed 246 and explicit ADMISSION HOLD.
- A2: `docs/coordination/tasks/A2-INDEPENDENT-SQL-232-ADMISSION-20261129.md` on A1 exact candidate; 232/232 raw/staged checks, independent disposable 246 rollback/replay and restricted SQL ACL checks, seven alternatives still open.
- A3: `docs/coordination/tasks/A3-FINANCE-G16-PHARMACY-BUSINESS-ACCEPTANCE-20261129.md`; original synthetic Fastify/PostgreSQL tests, clear mocked vs original distinction, no Production writes.
- A00: `docs/coordination/tasks/A00-REAL-PRODUCTION-COPY-232-REHEARSAL-20261129.md`; actual read-only production copy 72→232 in network-none RAM-only clone, retained unchanged live 72, no independent whole-V1 certification.
- Android: `docs/coordination/tasks/A00-ANDROID-EMULATOR-REAL-FASTIFY-EXACT-MAIN-20261129.md`; emulator 11/11, synthetic authenticated Android transport, no physical acceptance.

## A00 handoff / disposition

**NO-GO. No release signature issued.** Independent preflight reviewer: **A6 / Agent5**. No cryptographic/owner/merchant signature claimed. A00 must publish frozen combined exact SHA, close seven SQL dispositions and independent negative tests, supply approved effective migration/role graph, applicable recoverability and physical/merchant acceptance, then solicit a **new full independent A6 exact-SHA certification**. This report cannot be promoted to GO by editing its status alone.

No Production deployment, migration, finance, stock or settlement write was performed by A6.
