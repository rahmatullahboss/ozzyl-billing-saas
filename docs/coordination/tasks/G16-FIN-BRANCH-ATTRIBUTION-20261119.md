# G16-FIN — Branch-Wise Financial Attribution: isolated source/QA handoff

**Date:** 2026-11-19 (Asia/Dhaka). **Repository:** `rahmatullahboss/ozzyl-billing-saas`.
**Reviewed base / PR:** `19dd610c088b83c371a88b2cf31fc9bc68aeb002`, Draft PR #107.
**Task branch:** `task/g16-fin-branch-attribution-20261119`.
**Release:** **HOLD**; source candidate only. No production migration, activation, live finance change, `main` merge or deployment.
**Coordination:** PR #107 top-level comment #6998545700 requests G16/MUS canonical location/serial contract confirmation and serialized A00 integration before any shared-writer modifications.

## Source-owned scope

- `src/branch/g16-finance-origin.ts`: in-transaction origin validation reuses `g16PrincipalTx`, `g16BranchTx` and canonical `g16LocationTx`. For stocked items, **all actual canonical source locations** must be supplied and be in the issuing branch. For non-stock service items an explicit authorized terminal branch is required. No guessing branch from invoice, operator, current location picker or later handover. Cash collection/refund must match an active physical drawer; owner may operate refund/adjustment on another cashier's authorized drawer, subject to the existing canonical writer.
- `src/branch/g16-finance-report.ts`: read-only owner-only finance summary sourced from current `invoices`, `invoice_payments`, `refund_records`, full/partial return credit rows, `cash_shifts` and `cash_drawer_events`. **No second ledger**. Issue-branch net sales and due differ from event-branch collections/refunds. `EXCHANGE_CREDIT` is internal allocation, never physical collection/refund. Cash drawer entries are reconciliation evidence, not an additional payment.
- `src/branch/g16-reports.ts` and `src/branch/g16-routes.ts`: reuse canonical G16 owner report, with one repeatable-read snapshot. Existing cashier stock fields remain separate from owner-only finance.
- `sql/candidates/g16_finance_origin_guard_UNNUMBERED.sql`: additive candidate, never enrolled in migration manifest. Requires `g16_location_runtime_UNNUMBERED.sql`, after existing 036/038 finance migration. Immutable `invoices.issue_branch_id` and original `created_at`; nullable `void_branch_id` on existing invoices; ACTIVE mode requires source branch for new financial events, voids and shifts. No legacy null backfill. Cross-shop composite branch FK, cash-drawer event/shift/payment source coherence.
- `tests/g16-finance-origin.test.ts`, `tests/g16-finance-report.test.ts`, `scripts/g16-finance-pg18-qa.ts`: deterministic contracts and disposable PG18 synthetic integration.

## Explicit A00 / G16 / MUS shared-writer integration contract — NOT YET IMPLEMENTED

**A00 is sole serialized integrator.** G16 and MUS/Serial owners must confirm their canonical stock-location and physical serial evidence before any of the paths below are modified. Do **not** cherry-pick an alternative writer or apply the candidate migration until all below produce matching event source in the **same existing invoice/payment/refund/shift transaction** and the combined SHA is independently certified.

1. `src/app.ts`: immediate sale invoice `issue_branch_id`, initial payment `collected_branch_id`; void transition must atomically set `void_branch_id` without overwriting original sale timestamp/branch. No mixed-branch stock checkout without a reviewed contract.
2. `src/order-delivery-repository.ts`: tracked sale `issue_branch_id`; initial and late collection `collected_branch_id`; cash collection must use exact open shift, not old sale branch. Cancellation `void_branch_id`; delivery/handover must never modify original invoice issuance evidence.
3. `src/order-return-repository.ts`, `src/order-full-return-repository.ts`, `src/order-partial-return-repository.ts`, `src/retail/refund-repository.ts` and physical payout bridge: actual `refund_branch_id` (for each distinct refund event) and canonical physical payout/shift if CASH. No doubled refunds or stock returns. Internal exchange-credit legs remain separate from cash movement.
4. `src/retail/cash-shift-routes.ts`, `src/retail/cash-shift-repository.ts`, cashier refund/adjustment paths: open shift with authorized `branch_id`; each drawer event must inherit its locked shift branch and (when linked to a payment) match `invoice_payments.collected_branch_id`. Shift close/handover and collections serialize on the existing drawer row lock. Require event/shift branch in ACTIVE mode.
5. Existing invoice/order idempotency claims and audit stay canonical; create no finance log, ad hoc ledger, stock writer, or duplicated cash effect. Owner sees authorized branch reports; cashier gets **no owner finance fields**. Review native Android/web backward-compatible API and old LEGACY mode.
6. All unverified historic branch slots remain NULL, including cash shifts and collections. There is no truthful universal historical branch reconstruction. `SOURCE_EVENT_PARITY` is row-level accounting parity, **not** bank/PSP settlement or audited net profit. Withhold verified revenue for broken invoice/return/payment data.

### Production feature safety

Only after exact combined SHA, schema lineage reservation by A00, PG18 and browser regression, tenant FORCE RLS / role certification, real finance equivalence, cashier handover concurrency, reviewer approval and rollback-ready scheduled DB+media evidence may the integrator seek production release. Current flag remains **OFF**. The unnumbered candidate is not production migration SQL.

## Verified local QA (on this task branch before final commit)

- `npm run typecheck -- --pretty false`: PASS.
- `node --import tsx --test tests/g16-finance-origin.test.ts tests/g16-finance-report.test.ts`: 8/8 PASS.
- `G16_FIN_QA_DATABASE=g16finqa9 node --import tsx scripts/g16-finance-pg18-qa.ts`: 23/23 PASS, PostgreSQL 18, task-owned Docker port 55587; 87 existing migrations and two **unnumbered** candidates in a disposable database only. Includes two branches/two shops, genuine FORCE RLS isolation, owner/cashier denial, partial return credit, late payment, refund and void, immutable issue branch/date, branch-source FK, reversible failed transactions, duplicate linked cash event and real concurrent drawer close vs collection rollback.
- Existing repo `src/app.ts`/order/refund/shift shared writers not yet wired, so **real HTTP full checkout / late refund / cash-shift end-to-end / browser acceptance / Android hardware / production restore / migration deployment** are SKIP, release BLOCKED.
- No real customer or production financial records altered. Candidate has no rollout/activation or automatic backfill.

## Known unresolved risks

- `G16-FIN` report totals cannot be considered complete for newly active branches until every canonical writer produces provenance; otherwise ACTIVE mode fails closed and new financial postings are deliberately rejected.
- Concurrent grant/session/payout/write safety must be verified on the exact combined A00 SHA after shared writer integration. Current unit/report and PG18 source-guard tests do not certify that integration.
- Branch owner-wide reports require authenticated shop membership and current branch authorization. No cross-shop/platform admin universal finance view is authorized.
- Tax settlement, verified payment-provider remittance and true economic profit are **not** inferred from recorded `invoice_payments` or drawer cash; revenue refers only to net original-sale invoice amount less genuine credited returns. Do not label it audited revenue.
- A00 must reconcile event-date filtered historical reports and ensure report-to-existing-ledger parity across multi-branch invoice/refund/collection scenarios before unlocking flags.

## Final additional QA
- Related G16/cash shift unit regression: **61/61 PASS**.
- API compilation bundle (`npm run build:api`) **PASS**.
- Exact PG18 additional cases: original invoice issue timestamp immutable, actual shift-close-vs-collection lock/rollback, request replay idempotency and independent report-to-canonical-ledger totals comparison: **PASS**.
- For a fresh disposable PG18 QA invocation create a new task-owned `g16finqa<N>` database on local loopback port 55587, then use `G16_FIN_QA_DATABASE`; never run on production or shared QA.
