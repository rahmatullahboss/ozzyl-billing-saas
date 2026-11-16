# POS-EMI-01 — Electronics Showroom EMI backend — A00 integration handoff

**Date:** 2026-11-15
**Repository:** rahmatullahboss/ozzyl-billing-saas
**Branch:** task/pos-emi-01-backend-20261115
**Base:** origin/main 31d8e757a5f545039977db9cd517b646f4298dfc
**Issue:** #46
**Status:** task branch implementation only; **NOT merged, NOT deployed, NOT production-enabled**.

## Ownership and files

- `shared/showroom-emi-schedule.ts` + `tests/showroom-emi-schedule.test.ts`: reused from foundation branch (6 tests).
- `shared/showroom-emi-reconcile.ts` + `tests/showroom-emi-reconcile.test.ts`: immutable schedule + canonical return/refund reconciliation (11 tests).
- `src/showroom-emi-repository.ts`: plan preview/create/read/list/reschedule/cancel, original schedule history, real invoice-payment reconciliation, aging/dues.
- `src/showroom-emi-routes.ts`: API implementation **not registered** in `src/app.ts` (A00 owns route wiring).
- `sql/candidates/pos_emi_01_forward_only_UNNUMBERED.sql`: fresh schema candidate, FORCE RLS, composite invoice/plan FKs, append-only revisions/installments/audit events and restricted grants. **NOT** in migration manifest.
- `tests/showroom-emi-pg.test.ts`: isolated real PG18 synthetic fixtures, no existing merchant rows touched (7 tests: concurrency, replay, overcollection, RLS, revision, refund, void).

## Backend invariants

- **No second payment ledger:** collection invokes existing `collectOrder`, which remains the sole canonical writer to `invoice_payments` and `invoices.paid_minor`; existing cash attribution/audit apply as before.
- `invoice_payments` sum must agree with original `invoices.paid_minor`. No installment is marked paid merely because an SMS was sent or a local button clicked.
- Downpayment is already posted to the invoice **before** EMI creation. EMI snapshots total and amount already paid, and finances the difference. No new downpayment writer.
- Collections after the current revision baseline allocate oldest installment first. Return credit reduces latest scheduled amounts; manual refund reduces net collected. An installment cleared by return credit is `CREDIT_ADJUSTED` rather than falsely `PAID`; the `paymentState` value is derived solely from real collections and `creditAdjustedMinor` is separately disclosed. If adjusted receivable exceeds the immutable revision principal, reading fails closed with a review-needed conflict.
- Invoice is the **first write lock** for create, reschedule, cancel and EMI collections; unique active `(shop_id,invoice_id)` index. Existing `orderIdempotent` fences same-key retries in the same transaction. Two different keys cannot exceed canonical due.
- Original terms and all revision/installment/event rows immutable. Owner rescheduling inserts a new revision; old terms stay queryable in PostgreSQL.
- Cancellation terminates **EMI agreement only**; it NEVER forgives the canonical customer receivable or changes original invoice history.
- Voided/returned/settled agreements are not eligible for reminders. The detail response provides `effectiveStatus` and `reminderEligible`; any future notification worker MUST re-read both plus canonical due before dispatch.
- Supplier AP is never consulted or mutated by these EMI modules.
- No interest, late fees, financing charges or speculative payment verification.

## Proposed HTTP API (A00 must register and certify)

All paths: `/api/shops/:shopId/...`. Session + active shop owner membership are checked at request and transaction scopes. Request bodies validated with Zod; BDT is safe integer minor units (poisha). All POST mutations require `Idempotency-Key` (16–100 alphanumeric/_/- characters).

| Method | Path suffix | Payload / response |
|---|---|---|
| POST | `invoices/:invoiceId/showroom-emi/preview` | `{frequency:'WEEKLY'\|'MONTHLY',firstDueOn:'YYYY-MM-DD',installmentCount:1..60}`; projected no-write schedule |
| POST | `invoices/:invoiceId/showroom-emi` | Same + optional `reason`; creates original plan after invoice lock |
| GET | `showroom-emi?limit=25&offset=0` | Paginated plan details |
| GET | `showroom-emi/:planId` | Original and current terms, paid/due/overdue, canonical invoice reconciliation |
| POST | `showroom-emi/:planId/reschedule` | Same terms + mandatory audited reason; owner only |
| POST | `showroom-emi/:planId/cancel` | `{reason:string}`; agreement only, receivable preserved |
| POST | `showroom-emi/:planId/collections` | Existing `laterPaymentInput`: `{amountMinor,method,receivedOn,reference?}`; delegates canonical collection |
| GET | `showroom-emi/report?asOf=YYYY-MM-DD` | Due today, next 30d, overdue, 1–7/8–30/31–60/61+ aging. **Response explicitly says partial if >100 plans** |

All collection operations are **recorded manual POS payments**, not verified electronic-provider settlements. Native provider verification, payment-gateway evidence and SMS activation are outside this task.

## QA evidence and commands

Verified task-branch results: PG18.6 integration **7/7 PASS**; pure domain **17/17 PASS**; `npm run typecheck` **PASS**; `npm run build` **PASS**. Full existing monorepo regression, authenticated browser/Android UAT and live migration replay **SKIP** (A00 release gates).

```bash
node --import tsx --test tests/showroom-emi-schedule.test.ts tests/showroom-emi-reconcile.test.ts
EMI_PG_TEST=1 node --import tsx --test tests/showroom-emi-pg.test.ts
npm run typecheck
```

`EMI_PG_TEST=1` creates its own `emiqa_...` PostgreSQL schema and drops it in the test teardown. Preflight refuses non-localhost, non-55492 or non-`ozzyl_billing` targets and requires PostgreSQL 18. The PG test builds minimal synthetic canonical invoice/payment tables and exercises the **actual** `collectOrder` writer. It is not a full application migration/release test.

## A00 mandatory work before live activation

1. Resolve SQL namespace collision; **reserve a fresh migration number** after the canonical manifest tail and rename/ship the additive candidate with the exact approved filename. Do not reuse 082–086 or edit historic files.
2. Review/approve SQL DDL permissions, immutable trigger behavior, FORCE RLS and composite foreign keys. Add migration to manifest and run schema forward+replay under owner/app restricted roles in a fresh isolated PostgreSQL 18 database.
3. Register `registerShowroomEmiRoutes` in the current Fastify app using the existing requireShop/requireActive dependencies. Resolve contested route changes centrally.
4. Run real authenticated HTTP owner/cashier/disabled member, CSRF, two-tenant, retry and refund tests, then full checkout/return/stock/cash-shift/credit finance regression. Cashier access intentionally remains owner-only pending approval, consistent with existing tracked collection policy.
5. Add Web/Capacitor advanced checkout and owner schedule/aging views. Do not widen the compact normal POS checkout.
6. Improve >100-plan report aggregation: the current report **explicitly returns first-100 page totals** and reports `partial=true`, not an all-shop grand total. Add a scalable full-shop aggregate before claiming full production reports.
7. Review voided and returned historical schedules with real mixed-return invoice fixtures and large shop data; the response preserves historical installment amounts but `effectiveStatus` + `reminderEligible=false` forbid collection reminders.
8. Run independent security review, full native PG18 suite, fresh backup + restore certification, full browser/Android UAT and controlled deployment only under A00 release gates.

**Outside scope:** SMS delivery/scheduling, public tokenized invoice link, hardware/serial warranty, live financing provider, interest/penalties, Android APK production activation.

**No merge, push to main, live migration or deployment is authorized by this task.**
