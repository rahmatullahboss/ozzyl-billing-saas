# Agent 1 — Atomic Android/Web scanner batch and G16 combined acceptance (2026-11-23)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Branch:** `task/agent1-g16-mus-physical-final-20261123`  
**Integration source SHA:** `4bc3a5cfc1c6` (`origin/integration/a00-final-complete-20261122`)  
**Authority:** `OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md`  
**Release:** QA-only handoff to A00; NOT merged into main; NOT deployed; NO production migrations.

## Actual fixes

1. Shared React/Capacitor native multi-scan path now resolves each selling-unit, scale and ordinary barcode through the authenticated original API first, then applies ONE pure cart merge. The old direct calls to single-scan mutators could add earlier items before a later barcode's failure.
2. Exact selling-unit server quote is tied to barcode, product, unit version, base factor, quantity and line total. A quote for the new scan quantity can no longer assert that the combined previously existing quantity was repriced: verification is invalidated and the existing authenticated quote refresh effect must re-quote the total before checkout.
3. Scale barcode batch uses exact scale base-unit evidence and price, rejects a wrong barcode/product/quantity, and keeps each physical scale scan as its own original line.
4. Ordinary product scans never merge into a pre-existing scale or bundle row, which would otherwise discard immutable scale/bundle provenance. Batch size and canonical available-base checks fail closed without partial cart mutation.
5. The original server invoice POST remains the financial/stock authority. No changes to canonical G16 stock movement, original GRN, original invoice writer, COGS, RLS, migrations, native Android code or branch permissions.

## New exact-source test evidence

All commands ran in a new clean isolated task worktree, using independently launched **disposable** `postgres:18` containers bound only to `127.0.0.1`. Supplied `DATABASE_URL`, `DATABASE_OWNER_URL`, `G16_DATABASE_URL`, `CASH_REFUND_DATABASE_URL` and PG targeting variables were explicitly unset for PG scripts.

| Acceptance | Command | Actual result |
|---|---|---|
| G16 source, MUS units, original reservation, whole/partial physical pack, scanner | `node --import tsx --test --test-concurrency=4 tests/mus*.test.ts tests/g16-*.test.ts tests/physical-*.test.ts tests/native-scanner-batch.test.ts tests/order-stock-*.test.ts tests/purchase-pack-conversion.test.ts tests/pos-stock-guard.test.ts tests/return-stock-summary.test.ts` | **327/327 PASS** |
| Exact scanner-focused + unit HID behavior | `node --import tsx --test tests/native-scanner-batch.test.ts tests/mus-a00-scanner-units.test.ts` | **11/11 PASS** (also included in broad coverage) |
| Whole pack, mixed original return, invoice/COGS source contracts | `node --import tsx --test tests/tracked-mixed-pack-return.test.ts tests/serial-physical-pack-plan.test.ts tests/serial-physical-quantity.test.ts tests/g10-immutable-mus-snapshot.test.ts` | **19/19 PASS** (source/contract only) |
| Real PG18 canonical G16 + authenticated Fastify, cross-branch, wrong actor/tenant/replay, reservation/sale race, loss and rollback | `G16_QA_PORT=55683 node --import tsx scripts/g16-pg18-runtime-qa.ts` | **39/39 PASS** |
| Original GRN, signed accepted purchase, duplicate/rollback, authenticated HTTP | `G16_QA_PORT=55683 node --import tsx scripts/g16-original-grn-pg18-qa.ts` | **11/11 PASS** |
| Ordered A00 disposable schema composition | `A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55684 node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts` | **110/110 QA-only candidates applied, original 87 ledger entries unchanged** |
| Combined original cross-branch order, partial returns, expiry, remote pickup, replay, exact COGS | `AGENT_D_CROSS_BRANCH_QA=YES A00_FINAL_COMBINED_QA=YES G16_QA_PORT=55684 node --import tsx scripts/agent-d-cross-branch-order-http-qa.ts` | **10/10 scenario groups PASS** |
| Original two-person opening witness, shadow→active, historical partial handover, no duplicate original opening | `A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55684 node --import tsx scripts/agent-d-opening-http-pg18-qa.ts` | **10/10 PASS** |
| Chromium branch UI source/destination/reverse custody | `npm run test:e2e:g16-origin-recovery` | **3/3 PASS** |
| Web/API compile and build | `npm run typecheck`; `npm run build` | **PASS / PASS** |
| Shared Android packaged source and safe-config preflight | `npx cap sync android`; `npm run mobile:android:release:preflight` | **PASS / PACKAGE_CONFIG_PASS** |
| Real emulator/device scanner and USB/Bluetooth | `adb devices` | **NOT RUN — adb command unavailable; no attached device** |
| Formatting | `git diff --check` | **PASS** |

Disposable PG scripts are not allowed to run against actual shops. They do not authorize production schema admission.

## A00 dependencies and honest remaining release gates (NO V2 deferral)

- The installation-specific stock ledger, original GRNs, opening asset cost, witness photo evidence, branch users, exact merchant shelf counts and active cutover are not available in this isolated environment. Synthetic authenticated PG18 opening proof is not a real witnessed merchant certification.
- A00's historical divergent-branch reconciliation still records old Agent A whole-pack loss versus candidate **#65**, and mixed sealed/loose return versus candidates **#37/#90**, as **behavioral parity NOT independently certified** by old-vs-new *real PostgreSQL* paid/unhanded scenarios. Current source test PASS and combined SQL loading cannot be represented as that parity signoff. Do not blindly import legacy SQL.
- Exact original sealed-pack/serial/batch physical membership, external Agent 2 serial custody, Agent 3 money/COGS/actual G10 exchange settlement, Agent 4 pharmacy FEFO batch delivery and financial postings require coordinated transaction evidence and independent exact-tip acceptance. No second stock or money writer may be introduced.
- No real Android camera/scanner, Bluetooth/USB printer auto-cut, signed APK, merchant operator, installed migration history, backup restore receipt or independent security signoff was available. A00 retains migration admission, protected `main` integration, release and deployment authority.
- **Status: QA_ONLY / RELEASE_HOLD.** This task branch addresses an actual shared scanner bug and rechecks selected G16/MUS integration. It is **not** a claim that all assigned ACTIVE physical business flows or production release gates are complete.

## Changed source

- `web/main.tsx` — atomic authenticated native scan batch staging in shared React app
- `web/retail/native-scanner-cart.ts` — exact quote guards, scale batch and immutable row separation
- `tests/native-scanner-batch.test.ts` — unit/scale mixed batch, stale quote and row provenance regression
- This handoff document

**A00:** Cherry-pick/merge only after reviewing this branch's SHA and reconciling newer integration tips. No main merge, numbered SQL, flag activation or deployment from Agent 1.
