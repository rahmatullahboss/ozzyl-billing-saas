# G03 Cash Shift — Open / Cash Events / Counted Close: Local QA Candidate
Date: 2026-11-09 Asia/Dhaka
Canonical GitHub main before work: `bb937c58e23c14264a6c75b4a203e864cba18547`
Current task: `task/pos-g03-shift-open-close-20261109`, depending on unmerged G01/G04 branches.
Feature migration: `035_cashier_drawer_shifts.sql`. This is **not live**.

## Implemented
1. `cash_shifts`: opening float, actor-scoped shift, one OPEN shift per shop/cashier, immutable close snapshot with expected, counted, signed variance, audit, closed-by and reason.
2. `cash_drawer_events`: append-only, forced shop RLS, original invoice-payment composite FK/unique identity, only CASH method; no reuse of the same source payment across shifts. DB guard rejects posting into CLOSED shift and prohibits reopening/editing a closed row.
3. API Owner/Cashier: `POST /cash-shifts/open`, `GET /cash-shifts/current`, `GET /cash-shifts`, `GET /cash-shifts/:id`, `POST /cash-shifts/:id/close`. Owner may view/close other cashier shifts, and only OWNER may record explicitly audited `CASH_TOPUP`/`CASH_PAID_OUT`.
4. The same original transaction that persists an immediate invoice CASH payment atomically links its payment ID to the actor's OPEN shift. Tracked order initial CASH and later CASH collection both use the source-linked event. Manual bank/mobile payments do **not** count as till cash.
5. If no OPEN shift exists but that cashier has previously opened a shift, an immutable `CASH_DRAWER_UNASSIGNED` audit marks new CASH payment; it is never injected into a historical CLOSED shift. A cashier who has never opted in retains old CASH checkout with no extra audit event.
6. Fast responsive `CashShifts` interface in owner and cashier navigation (desktop and mobile), optional opening float, expected cash, source events, owner cash in/out, counted close, signed variance, previous shift history. No shift required for ordinary POS checkout.
7. Replay-protected POSTs preserve request idempotency when network outcome is ambiguous. Cash shifts do not change existing retail income, management expense or bank books.

## Exact local QA evidence
- Candidate `df0dc2d3e2226e7d0403f24da5cad96990651b80`: `npm run build` PASS (full tsc/Vite/API compile).
- Candidate `e2c5f997d80f7c5152fa85fbe9abbb56409a4d8d`: isolated browser batch 3 **2/2 specs PASS**, including new Cash Shift UI sign-up, opening float, mixed cash/bank bill, explicit drawer money movement, counted close and zero variance. Browser DB disposable.
- Candidate `d2951991b08a3f40f2a807d99e1957aef7187cb5`: PostgreSQL integration + unit **27/27 PASS** after correcting a test fixture's canonical product-name mismatch. New tracked order first/later CASH and manual BANK separation verified. Migration replay `31 applied/31 skipped`, disposable DB dropped.
- Latest additional test verifies no extra audit event for merchants who have never opened shifts; re-run QA and record final SHA after this documentation commit.
- Previous fail on a new test was a fixture's `PRODUCT_IDENTITY_MISMATCH`, not a working runtime defect. It was corrected and confirmed PASS.

## Not yet covered / release blockers
- Cash refund records are `recorded_only`; a refund event **cannot** automatically be assumed physically disbursed from this cashier's drawer. Therefore refund source-to-drawer allocation is not implemented: record explicit owner-paid-out where physically applicable. This must not be represented as automatic refund reconciliation.
- Management expense and supplier payment rows do not identify a source cash drawer. Cash payouts are explicitly manual with a separate reason, not retroactively converted into expense or bank settlement.
- Distinct cashier identities may share one real physical till; the current model is per-cashier, not a certified multiple-person shared physical drawer. Need merchant UAT and explicit shared-drawer workflow before asserting the model fits those locations.
- Full native regression suite, independent finance/security review, production-copy migration rehearsal, R2 encrypted DB+media backup and independent restore, exact main merge/deploy and device/merchant UAT remain OPEN. A prior monolithic full test exceeded a 110s child timeout, **not** a PASS.
- Cross-module accounting/COGS/PITR and G03 advanced handling remain incomplete. Do not label G03 fully released or production-ready.

## Safety
Keep the task branch isolated. No production data, deployment, or main merge has been performed. Migrations 030–035 are sequential and not independently releasable without all parent changes and final required gates.

## Expanded local regression — tested code SHA `074e0a4fd53a89e78af126ce8e23022a6089475f`
- Exact disposable PostgreSQL forward/replay migrations: `31 applied` on clean DB, `31 skipped` on rerun; G01+G03 supplier/shift tests **27/27 PASS**, 0 fail, 0 skipped, including a direct DB check that CLOSED-shift cash events are rejected and no unassigned-cash audit is added for a merchant who never opted in.
- `POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=3 OZZYL_E2E_END_BATCH=3 ...`: **2/2 spec PASS** (Cash Shift owner UI plus Bluetooth printer regression).
- Browser batch **18**: **2/2 spec PASS** (Supplier Purchase and Tracked Orders flow).
- Browser batch **20**: **2/2 spec PASS** (Walk-in Customer and Tracked Orders role QA).
- `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts`: PASS; schema/permissions preflight, TypeScript, stock guard **8/8**, operational tests **18/18**, complete Vite/API build.
- All synthetic QA databases were disposable and removed by the harness. These are selected regressions, **not** the full 42-file browser matrix or full monolithic native finance suite.
- No main merge, production migration, production release or live sale/merchant device acceptance is claimed.

## Concurrent main moved during task — required reconciliation
At final GitHub verification, `main` advanced from `bb937c5` to `8841250cd6a0236bd39f7624d34a0925638ebfaa` (two auth-routing commits). The Cash Shift task branch is behind by two main commits. The newly released route work changes **`web/main.tsx`**, which this task also changes. Do not overwrite the signed-in URL/history fix by blindly merging the POS task branch.

Next source integration must:
1. Merge or rebase onto fresh origin/main in an isolated task branch; retain signed-in URL state synchronization, back/forward and deep-link restoration.
2. Add `shifts` to the newer `web/retail/app-location.ts` authenticated view registry, with owner/cashier access, before enabling the Cash Shift nav.
3. Reconcile the `web/main.tsx` view/navigation modifications with the new shared route change rather than replacing its file with an older version.
4. Re-run `tests/app-location.test.ts`, `browser-tests/authenticated-app-routing.spec.ts`, Cash Shift, Walk-in and Supplier browser suites, plus independent tenant/finance and production backup/restore gates.
These are **release blockers**, not a failure of the earlier `074e0a4` isolated source tests.

The task remains a non-released isolated candidate; GitHub `main` and the production site were not changed by this task.
