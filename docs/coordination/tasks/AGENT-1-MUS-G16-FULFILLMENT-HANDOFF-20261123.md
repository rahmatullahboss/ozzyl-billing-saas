# Agent 1 — Multi-Unit, Stock, G16 Fulfillment Handoff (2026-11-23)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Owner master tracker:** `docs/coordination/tasks/OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md`
**A00 parent integration branch:** `integration/a00-final-complete-20261122`
**Parent SHA used:** `6dbca238ae4efa32085e3ce0df0fc5d9da275795`
**Agent 1 task branch:** `task/agent1-g16-one-sided-custody-20261123`
**Initial implementation commit SHA:** `7aed418b3604469ea2947c49822ffb9e725f700e`
**Continuation UI/QA implementation SHA:** `f2023fa4e6012abf123920ee9d55b7f41ea412ef`
**Handoff-document commit SHA:** use `git rev-parse task/agent1-g16-one-sided-custody-20261123` once pushed; A00 must pin that immutable tip.
**Branch disposition:** isolated task branch, NOT merged into `main`, NOT deployed, NOT a production-migration admission.

## Implemented in this checkpoint

1. **Separate physical custodianship by branch.** A cashier granted only SOURCE may request/dispatch and confirm returned original goods without requiring permission over the destination. A cashier granted only DESTINATION may read the incoming transfer and receive/reconcile it without source-stock access. All actions revalidate tenant, active actor-side grant and active physical counterpart; wrong-side writes remain denied by the server.
2. **Read-side least privilege.** Transfer list visibility uses active source OR destination grant. Transfer detail returns `canDispatch`, `canReceive`, `canRecoverOrigin`; serial/pack/batch candidate selectors are limited to permitted physical lanes. Origin-only fallback remains available and does not duplicate an ordinary visible transfer row.
3. **Minimal cross-branch destination discovery.** Location API returns `transferDestinations` containing only active destination ID, branch ID, code, name and kind; the existing `locations` list and stock-reading endpoints remain branch-scoped. Cashiers without any active branch grant see no counterpart directory; quarantine cannot be an ordinary destination. No cross-branch quantity, cost, customer or ledger is exposed.
4. **Shared React/Capacitor workspace.** Destination dropdown accepts only minimal directory entries, source dropdown still selects only owned stock locations. Dispatch, receipt, origin recovery and owner-only sealed shortage controls render only when appropriate; the backend remains the enforcement authority.
5. **Negative/replay evidence and prerequisite correction.** Extended real PG18/HTTP and Chromium tests with source-only, destination-only, revoked permission, replay, concurrent stock, and copy-free fulfillment. Original GRN isolated fixture now loads its required tracked-order SQL before GRN SQL, without registering migrations.

All changes reuse original canonical stock movement, original invoice/payment/GRN, provenance and original G10 accounting; this checkpoint creates **no** competing stock ledger, direct unauthorized DML, finance writer or migration.

## Recovered A/D work already in parent integration (not rewritten)

- Agent A source pack movement/COGS witness, sealed pack/loss/quarantine, repack and mixed-unit implementations: pre-existing integration, **QA_ONLY**, not new production approval.
- Agent D reverse origin custody, cross-branch original reservation/handover/partial/full return, remote pickup and origin recovery: pre-existing integration, exercised on the fully composed candidate in this checkpoint.
- Baseline 87 registered migrations remain untouched; 107 additional ordered `UNNUMBERED` proposals remain `QA_ONLY_NOT_ADMITTED`. A00 must not infer a safe live migration from disposable PG18.

## Acceptance actually executed

| Gate | Exact command / fixture | Result |
|---|---|---|
| Focused MUS/G16/stock/pack/unit/scanner source | `node --import tsx --test --test-concurrency=4 tests/mus*.test.ts tests/g16-*.test.ts tests/physical-*.test.ts tests/native-scanner-batch.test.ts tests/order-stock-*.test.ts tests/purchase-pack-conversion.test.ts tests/pos-stock-guard.test.ts tests/return-stock-summary.test.ts` | **323/323 PASS**, 0 fail |
| Actual PG18 G16 canonical custody, concurrent checkout/dispatch, authenticated Fastify, tenant isolation, wrong branch, replay and rollback | `G16_QA_PORT=55584 node --import tsx scripts/g16-pg18-runtime-qa.ts` (sensitive database URL environment unset; own disposable PG18 database, 2026-11-23 continuation) | **39/39 PASS**, 87 baseline |
| Original supplier GRN/return and original AP, concurrent stale balance, rollback, authenticated HTTP | `G16_QA_PORT=55580 node --import tsx scripts/g16-original-grn-pg18-qa.ts` (after baseline; two QA-only candidate prereqs installed in disposable database) | **11/11 PASS** |
| 107-candidate *disposable* schema composition, preserve 87 ledger entries | `G16_QA_PORT=55975 A00_COMBINED_DISPOSABLE_QA=YES node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts` | **107/107 composed; 87 unchanged** |
| Real Fastify cross-branch original order/partial return/expiry/logical split/remote pickup | `G16_QA_PORT=55975 AGENT_D_CROSS_BRANCH_QA=YES A00_FINAL_COMBINED_QA=YES node --import tsx scripts/agent-d-cross-branch-order-http-qa.ts` (on 107-candidate disposable schema) | **10/10 distinct PASS groups** |
| Chromium branch-specific UI + source-only reverse custody | `npm run test:e2e:g16-origin-recovery` | **3/3 PASS** |
| TypeScript + production Web/API bundle | `npm run typecheck`; `npm run build` | **PASS / PASS** |
| Shared Capacitor assets / package gate | `npx cap sync android && npm run mobile:android:release:preflight` | **PACKAGE_CONFIG_PASS**, not native/device |
| Exact combined privileged security catalog | `G16_QA_PORT=55975 node --import tsx scripts/a00-combined107-catalog-pg18-qa.ts` | Early ACL/role/signature checks PASS; **incomplete** at a separate pharmacy whole-lot fixture missing from this isolated DB; do not claim full catalog PASS |
| Android emulator and real barcode/USB/BT receipt | No `adb` or attached emulator in this workspace | **NOT RUN / BLOCKED** |

Always unset `DATABASE_URL`, `DATABASE_OWNER_URL`, `G16_DATABASE_URL`, `CASH_REFUND_DATABASE_URL` and other production DB variables for disposable scripts. Never apply `sql/candidates/*_UNNUMBERED.sql` on a live installation using these commands.

## Complete / ongoing / release-blocking inventory (NO V2 deferral)

| Mandatory scope | Source status at checkpoint | Still needed before complete claim |
|---|---|---|
| Agent A/D recovery and diff | Reviewed, recovered into parent integration; this task is based on latest parent SHA | A00 reconcile against any newer branch tips before integration |
| Piece, Strip, Packet, Box, Carton and custom conversions; unit barcode/price snapshots | Source implementations + focused source test PASS | Merchant scenario matrix on final combined SHA, historic reprint/discount across all units, physical scanning |
| Sealed opening, repack, mixed bundle and exact pack/serial conservation | Integrated source and limited native tests; QA_ONLY | Complete actual opening-to-return original invoice + serial membership matrix and independent reviewer |
| Canonical location stock, branch/warehouse setup, per-branch permissions | Existing integrated source + new one-sided custody fix; PG18/HTTP PASS | Production opening certification per installed shop, active tenant's historical import and real branch user signoff |
| Opening stock cutover/physical count | QA_ONLY; unproven cutover correctly blocks ACTIVE | Original opening source and all writer certification, witnessed physical count, migration governance approval |
| Request/approval/dispatch/partial receipt, shortage/damage/reject, reverse transit/origin recovery | Real PG18 39/39 with two distinct branch cashiers, authenticated HTTP and combined original cross-branch 10/10 PASS; fixes included here | Independent exact tip reviewer, merchant physical handover/receiving acceptance, serial/batch cross-module certification |
| Cross-branch sale/reservation/handover/return/refund | Combined QA 10/10 PASS on original writers | Joint Agent 2 serial and Agent 3 G10 settlement and negative money/COGS acceptance |
| Invoice provenance, stock and COGS never duplicated | Scoped concurrent and rollback tests PASS | Complete final main candidate data-correction/reconciliation and all transaction writer audits |
| Mobile unit selection, camera scanner, labels and prints | Shared React Chromium PASS; Capacitor sync PASS | Native emulator, real camera/scan, USB+Bluetooth cut and merchant-signed artifact verification |
| All independent QA/release gates | NOT COMPLETE | Final exact-SHA PG18, Chromium, Android, finance security signoff, live restore receipt, authorized migrations and A00 deployment |

## Cross-agent dependencies / blockers

- **Agent 2 (Serial/electronics):** verify exact serial, sealed pack member and original invoice hold/return/replace against this source-only/destination-only custody. Do not add second serial movement or original-money writer.
- **Agent 3 (Finance/G10):** validate cost provenance, original money/cash drawer/due/COGS for split-branch returns/exchanges, partial refunds, supplier AP and new original payment correction. Do not add second cash or stock ledger.
- **Pharmacy agent:** needs complete original batch reservation, FEFO, quarantined disposition, handover and customer partial return with exact canonical lot/location; the catalog's whole-lot tenant fixture is not yet completed here.
- **Migration owner + A00:** perform *read-only* installed migration history audit, allocate collision-free forward-only numbered approvals for 107 candidates, final exact-source independent RLS/security test, automatic DB+private-media R2 restore proof and approved release process.
- **Hardware/operator/QA:** Android emulator and real device (camera, barcode, Bluetooth SPP auto-cut), merchant physical count/receipt and independent role-security signoff.

**Release decision: HOLD.** The patch is ready for **A00 protected branch review/integration**, but the whole Agent 1 mandate is **not yet fully functionally certified for Version 1**. Do not move started functions to V2, turn on ACTIVE feature flags on production, merge to `main`, or deploy until the unresolved P0 gates are closed. A00 owns `main` merge and deployment.

## Agent 1 continuation checkpoint — 2026-11-23 (implementation f2023fa4)

**Changed paths:** `scripts/g16-pg18-runtime-qa.ts`, `web/retail/G16BranchWorkspace.tsx`, `browser-tests/g16-one-sided-custody.spec.ts`. No SQL, migration manifest, stock writer, serial writer, finance writer, permission grants or platform-specific Android native code changed.

**Functional/UI improvements:**

- Extended the original PostgreSQL 18 fixture with an independent six-piece SKU. Source-only cashier requests and physically dispatches four pieces, destination-only cashier accepts three and returns one; source independently confirms reverse arrival. Original stock stays six, final physical distribution is 3+3 and duplicate dispatch/receive creates no further location events.
- Added **actual authenticated Fastify HTTP** end-to-end source-only request, owner approval, source-only dispatch, destination-only receipt and replay; wrong-side writes and remote source-stock reads return 403. Original physical shop-wide stock stays conserved at six.
- In the shared React/Capacitor transfer form, automatically select a destination different from the current source; never present the source itself in destination choices and disable submission until both sides are valid. No duplicate UI or native implementation.

**Run-now risk-based verification (exact implementation SHA f2023fa4):** isolated localhost PostgreSQL 18 `G16_QA_PORT=55584` 39/39 PASS, 87 registered baseline migrations; Chrome `npm run test:e2e:g16-origin-recovery` 3/3 PASS, including destination selector and branch action isolation; `npm run typecheck` PASS. The unchanged MUS core, GRN and combined-candidate SQL were not modified. Reuse prior 323/323 source, 11/11 original GRN, 107/107 disposable candidate composition and 10/10 combined cross-branch QA only as **prior-source evidence**, not re-certified final-SHA full acceptance.

**Still doing / blockers:** Whole Agent 1 scope is not marked complete. A00 must reconcile latest integration ancestry and obtain independent exact-tip review, migration admission, real opening/merchant physical counts, Agent 2 serial+pack physical writer and Agent 3 refund/COGS source accounting signoffs, native Android/physical barcode and Bluetooth printing evidence. No previously started function is deferred to V2.

**Handoff readiness:** This task branch is prepared for A00 review and non-force integration only. `main` merge, production migration, feature activation and deployment were **not** performed by Agent 1.
