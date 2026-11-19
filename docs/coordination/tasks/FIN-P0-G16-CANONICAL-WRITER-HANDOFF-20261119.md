# FIN-P0 — G16 original Finance writer pre-insert integration (2026-11-19)

**Status: PARTIAL IMPLEMENTATION / RELEASE HOLD.** Never activate candidate SQL, G16 flags, merge `main`, or deploy on this handoff. This is not a full FIN-P0 closeout.

## Source and ownership
- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Exact integration parent: PR #110 at `df71da64731c4aedb6f141a8087d70da9de07ca6`.
- Finance owner source already in parent: PR #109 at `a8a7a95ffc11edfdc7c8920a62a09dc0a7b2dc19`.
- Isolated branch: `task/fin-p0-g16-canonical-writers-20261119`, worktree `/data/pos/ozzyl-fin-p0-g16-20261119`.
- Shared `src/app.ts` modification is *proposed* for exclusive A00 integration review. No changes were made to another agent worktree.

## Implemented in original canonical transactions
1. ACTIVE immediate checkout resolves actor/session, SALEABLE location, real branch grant and lock **before** the original invoice INSERT. It supplies `invoices.issue_branch_id` on INSERT; legacy runtime OFF retains its original column list.
2. The original payment INSERT supplies `invoice_payments.collected_branch_id` before the Finance BEFORE INSERT guard. Same committed invoice/payment/stock/audit/idempotency transaction; no second ledger or checkout engine.
3. Restricted G16 physical-stock SQL still performs physical source-line posting, but **verifies** immutable invoice branch and payment branch instead of stamping them later. Existing narrow UPDATE column privileges remain solely to support PostgreSQL `SELECT ... FOR SHARE` row locks; Finance immutable-source triggers remain unchanged.
4. Original cashier-shift opening accepts authenticated, branch-authorized branchId for ACTIVE shops, stores it on INSERT, and returns it on read/list. The original cash-drawer payment event uses the **payment's collected branch** and checks it equals the OPEN shift branch before INSERT; mismatch rolls back the entire payment/stock transaction. Original owner manual drawer adjustments inherit the shift branch. Runtime OFF retains legacy SQL/behavior; unknown historic origins are not backfilled.
5. A new combined PG18 guard assertion proves direct ACTIVE original invoices, payments, refunds and shifts lacking their required branch are rejected without phantom rows.

## Fresh evidence (isolated disposable PostgreSQL 18 only)
- `npm ci --no-audit --no-fund --prefer-offline` — PASS.
- `npm run typecheck` — PASS.
- `npm run build:api` — PASS.
- `git diff --check` — PASS.
- `node --import tsx --test tests/g16-branch-warehouse-contract.test.ts tests/g16-finance-origin.test.ts tests/g16-finance-report.test.ts tests/cash-shift-reconciliation.test.ts tests/cash-refund-payout-contract.test.ts` — **47 PASS / 0 FAIL**.
- `G16_QA_PORT=55693 node --import tsx scripts/g16-pg18-runtime-qa.ts` — **34 PASS / 0 FAIL** using task-owned `127.0.0.1:55693/g16qa` with original 87 migrations + all THREE unnumbered location, active sale and Finance candidates.
- Live-in-test authenticated Fastify `POST /bills` **201**, same-key replay **200**, changed-key-body **409**, missing/wrong branch denied; true concurrent stock/transfer race, monetary snapshot and payment/shift/drawer match validated. Cash shift `open` and concurrent `close` idempotency tested.
- FORCE RLS, cross-shop isolation, role revocation, and restricted G16 executor probes passed within the same PG18 run.
- These are **disposable synthetic QA** facts, not production certification.

## Follow-up: G16 COGS sidecar permission regression (isolated, 2026-11-19)
- Root cause: original migration 055's `cogs_record_stock_movement()` executes under the `ozzyl_g16_bill_poster` SECURITY DEFINER context for an ACTIVE immediate sale. The no-login poster lacked the COGS tables' access, so the sidecar swallowed SQLSTATE `42501` as a nonblocking failure and no valuation event was recorded. **Do not alter the canonical 055 history.**
- Narrow additive fix only in unnumbered `g16_active_immediate_sale_UNNUMBERED.sql`: poster receives COGS valuation `SELECT,INSERT` and only the same five valuation UPDATE columns available to the canonical app, COGS event `SELECT,INSERT`, and opening evidence `SELECT`. No COGS DELETE, history UPDATE, or new money writer. Original FORCE RLS and derived-write triggers still apply.
- Fresh local TypeScript `npm run typecheck` **PASS**; `node --import tsx --test tests/g16-finance-origin.test.ts tests/g16-finance-report.test.ts tests/cash-shift-reconciliation.test.ts tests/cash-refund-payout-contract.test.ts` **19/19 PASS**.
- Fresh disposable PostgreSQL 18 (private loopback port 55693, database `g16qa`): `G16_QA_PORT=55693 node --import tsx scripts/g16-pg18-runtime-qa.ts` **34/34 PASS**, including original 87 migrations plus the three unnumbered candidates, authenticated Fastify HTTP, concurrent stock/finance, tenant/RLS/revocation checks and the new assertion requiring exactly one original COGS event for a G16 sale with unknown cost. No fabricated profit/COGS or cash value.
- This fixes the observed G16 poster-side permission path in the candidate, **not** the outstanding original tracked-order/refund/void/payout writer integration. It is not exact-final-release certification, a numbered migration, or a production change.

## Follow-up: original physical cash refund payout branch (isolated, 2026-11-19)
- Original 038 `confirm_physical_cash_refund()` inserts an owner-authorized, immutable `cash_refund_payouts` record, then the linked `cash_drawer_events` row without a G16 branch. The additive, **unnumbered** G16 Finance BEFORE INSERT guard now stamps **only** a `CASH_REFUND` drawer event whose same-ID original restricted payout, shop, shift, cashier, owner, amount and disbursement timestamp exactly match. Event branch comes from the original OPEN cash shift, **never** issue/refund/cashier inference. Every other unstamped direct drawer insert remains rejected.
- The original restricted 038 SQL function, historical migration, original invoice/payment/refund amounts, original CASH refund evidence and security/immutability guards are unchanged. No second money ledger or direct refund DML privileges.
- Fresh disposable PostgreSQL 18 `G16_QA_PORT=55694 node --import tsx scripts/g16-pg18-runtime-qa.ts`: **35/35 PASS** including an actual executor-login-role call of `confirm_physical_cash_refund()`, cross-branch source versus payout drawer proof, duplicate payout 23505, generic app denial 42501 and original COGS regression. Canonical 87 migrations + the same 3 unnumbered candidates, isolated synthetic data.
- `npm run typecheck` PASS on this amended candidate. Full tracked refund write path, mixed partial return and whole-chain release certification are **still BLOCKED**.

## Follow-up: original non-stock tracked issue, later collection and unpaid void (isolated, 2026-11-19)
- Added `g16OriginalPostingBranchTx()`: single-transaction original source verification gated by live G16 authority, authenticated session, branch grant and canonical Finance origin contract. It does not insert new money or stock history.
- Existing original tracked-order API now accepts explicit `branchId` at invoice creation, `branchId` plus `cashShiftId` per collected payment, and `branchId` on unpaid cancellation. Original invoice issue source stays immutable; later bank/cash collection and physical shift may be a different authorized branch. Direct non-ACTIVE clients retain the legacy SQL path and cannot secretly opt into G16.
- **Only non-stock/service tracked issues** can pass this original G16 integration. Physical catalog/bundle/scale lines still fail closed because the Stock-P0 canonical source-location/reservation owner has not supplied verified location evidence. Do not re-enable physical tracked orders by accepting an arbitrary branch.
- Fresh disposable PG18 `G16_QA_PORT=55699 node --import tsx scripts/g16-pg18-runtime-qa.ts`: **36/36 PASS**; original writer service issue, initial MANUAL_BANK at a distinct branch, later CASH into the verified OPEN shift, duplicate request replay, branch mismatch denial and unpaid original void; plus real authenticated Fastify HTTP service issue and late MANUAL_BANK collection. Full 87 canonical migrations and 3 unnumbered G16 candidates; no production data.
- `npm run typecheck` PASS. The original shared `src/order-delivery-repository.ts`, routes, schema and contract require explicit A00/Stock owner review before integration. Not a complete stocked tracked-order/refund release or an exact-final-SHA acceptance.

## Explicit P0 blockers — NOT COMPLETE
1. **Physical catalog/bundle/scale tracked** creation, source-location reservation, partial/full delivery and its later return/collection remain blocked on Stock-P0/A00 canonical provenance. Non-stock service issue/collection is a narrow tested subset; never assign physical stock from the invoice or cashier branch.
2. Full/partial original refunds, paid physical returns and void/cancel, exchange credit versus actual cash, and refund stock re-entry still need original-owner integration and atomic source evidence. Only unpaid nonstock void is now tested; other ACTIVE unstamped writes fail closed.
3. Restricted original `confirm_physical_cash_refund()` is now source-attributed through verified same-ID payout/shift, PG18 tested. The **authenticated HTTP refund-record creation-to-payout chain** and branch-aware return/refund UX remain unverified; generic app and duplicate payout remain denied.
4. Branch-aware Cash Shift and order UI must send authenticated event-specific `branchId` and actual OPEN `cashShiftId` only where ACTIVE. Backend guards exist; owner/cashier capability parity, shift handover and concurrent close in the full tracked workflow still require acceptance.
5. Full exact-SHA independent Finance/Security/Stock review, original ledger reconciliation across all writer classes, registered migration lineage and all-installation history audit, authenticated multi-branch browser, Android and deployment approval are pending.

**A00 handoff:** Review shared app/checkout changes and coordinate order/refund writer ownership before any cherry-pick. The candidate remains OFF and unnumbered. Do not claim full release acceptance from this branch.
