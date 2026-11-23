# Agent 3 — Canonical Finance Posting & A00 Integration Handoff (2026-11-23)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Task branch:** `task/final-agent-c-g10-finance-20261122`
**Integration target:** `integration/a00-final-complete-20261122`
**Master tracker (integration authority):** `docs/coordination/tasks/OZZYL-BILLING-MASTER-COMPLETION-TRACKER-20261123-BN.md`
**Disposition:** **PARTIAL IMPLEMENTATION / QA-ONLY MIGRATION / NOT RELEASE READY**.

## 1. One canonical journal — verified new executable slice

Original `invoice_payments` remains the one money event journal. An owner must first create the existing immutable Payment Correction review with an exact snapshot digest. The new `POST /api/shops/:shopId/orders/:invoiceId/payment-correction-review/:reviewId/post` endpoint, with `Idempotency-Key` and `{snapshotDigest}`, verifies current membership, authenticated owner/session, active G16 authority, original branch, source refund allocation, stale snapshot and source amount. The narrowly scoped PostgreSQL SECURITY DEFINER writer then atomically:

1. Appends a negative **MANUAL_BANK / MANUAL_MOBILE recorded-collection compensation** to `invoice_payments`, linked to the original payment ID and review ID.
2. Reconciles the **original invoice paid_minor cache**, raising due without creating any cash refund or new bank/provider event.
3. Saves a source-linked `ORDER_PAYMENT_CORRECTION_POSTED` audit receipt.
4. Uses existing transaction and idempotency fencing. Posting rollback or duplicate requests cannot create a double journal posting.

**Original payment rows, their method, original received date and source details remain immutable.** The correction has its own recorded date. The customer-facing original payments list still shows the original payment, while the correction review history exposes the compensating posting.

**Deliberate safety limits:** CASH payments, real cash disbursement, external refund, manual payment-method replacement and overcollection corrections are not enabled by this writer. No new bank account/deposit workflow or secondary ledger has been created.

## 2. Current task-completion mapping (owner mandatory items)

| IDs | Requirement | Evidence / outstanding |
|---|---|---|
| 1 | Recover Agent C | Existing G10/G16 finance + original stock/refund reports reviewed and reused; no duplicate ledger |
| 2–4 | Actual correction, compensating postings, immutable source | **PASS for original manual noncash amount reduction only** in disposable PG18 |
| 5 | Wrong amount **and wrong method** | **PARTIAL**: wrong amount posted; wrong method replacement, cash and extra collection **OPEN** |
| 6 | Cash collection/drawer reconciliation | Existing cash shift authority retained; correction-specific physical cash leg **OPEN** |
| 7 | Actual refund/reversal | Original refund writers retained; refund source cap after a correction **PASS**; physical reversal combinations **OPEN** |
| 8–11 | ACTIVE G10 Exchange, upgrades, downgrades, internal credit vs real cash | **OPEN with Agent 2/A00**, no invented financial settlement |
| 12–13 | Supplier payable/settlement, supplier returns and AP offset | Previously implemented foundations exist; full V1 scenario certification **OPEN** |
| 14–15 | Branch attribution and cross-branch finance | Original attribution retained, linked correction uses original collection branch; cross-branch full suite **OPEN** |
| 16–17 | Original physical COGS and return cost reversal | Existing COGS evidence retained; end-to-end stock/return provenance with Agent 1/2 **OPEN** |
| 18–19 | Expense/salary accounting and audited P&L | Existing reports retained; all-channel audited P&L **OPEN** |
| 20 | Invoice/payment/return correction reconciliation | **PASS for tested manual noncash sources**, comprehensive historic cohorts **OPEN** |

Do **not** change any OPEN item to COMPLETE without actual canonical posting and independent PG18 evidence.

## 3. Files introduced / changed

- `sql/candidates/g16_payment_correction_non_cash_posting_UNNUMBERED.sql` — proposed append-only signed compensation, no-login writer, trigger/ACL, refund allocation cap.
- `src/branch/g16-payment-correction-review.ts` — exact snapshot/current-source validation, linked posting and receipt history.
- `src/order-delivery-routes.ts` — authenticated owner-only idempotent POST endpoint.
- `src/order-delivery-repository.ts` and `src/branch/g16-tracked-refund-allocation.ts` — avoid showing a negative row as an original collection/refundable source and subtract corrected amounts from refund availability.
- `src/branch/g16-finance-period.ts`, `src/branch/g16-finance-report.ts` and `src/report-cashflow.ts` — signed *recorded manual* corrections in reports, while counts/physical cash/refunds retain existing restrictions.
- `web/retail/PaymentCorrectionReview.tsx` — original review + explicit noncash posting button/immutable receipt; CASH posting deliberately unavailable.
- `scripts/agent-c-g16-payment-correction-pg18-qa.ts` — disposable PG18 actual HTTP + database commit/rollback/replay/concurrency/tenant/refund/reconciliation acceptance.
- `tests/g16-finance-period.test.ts` — signed recorded-manual negative daily event without fake cash movement.

## 4. Verified local acceptance (disposable PG18 only)

- Dedicated container `ozzyl-agent3-correction-qa-20261123`, loopback `127.0.0.1:55581`, database `g16qa`. Not connected to the deployed POS database.
- Baseline **87** canonical migrations + **105** previously tracked unnumbered schema candidates staged successfully. The new candidate was applied **in disposable QA only**, without touching `schema_migrations`.
- Original manual recording **200** → source-linked correction **−75** → invoice recorded paid **125**, due **75**. Original row unchanged, audit count exactly one, cash drawer count unchanged.
- Repeated same key returns identical receipt; second different key denied; posted review cannot be withdrawn.
- Wrong-shop, cashier and over-allocation refund attempts rejected.
- Forced transaction rollback leaves original recorded due, payment row count and audit history unchanged.
- Concurrent distinct-key posts of one second review: **one commit; one rejection**. New paid **100**, exactly two total correction receipts.
- Original branch finance report reflects corrected net recording; no fake physical refunds.
- A genuine previous-day manual collection corrected on the next day yields a signed negative current-day report (−150 minor units in the synthetic cohort). Both order summary and branch-period report agree; no physical refund is fabricated.
- `node --import tsx scripts/agent-c-g16-payment-correction-pg18-qa.ts` completed PASS with `AGENT_C_CORRECTION_DISPOSABLE_QA=YES G16_QA_PORT=55581`.
- Targeted **15/15 unit tests PASS**; `npm run typecheck` **PASS**; `npm run build` **PASS**. Existing Vite chunk-size warning is nonblocking.

## 5. Migration admission gate (A00 owns)

This SQL is **UNNUMBERED**; it is **not** a production or registered migration. A00 must independently assess: function owner/no-login ACL/SECURITY DEFINER and RLS, SQL trigger role lineage, signed correction compatibility across every legacy `invoice_payments` reader and full/partial refund path, manual collection-only semantics, cross-branch event attribution, and historical/reporting dates. The previous strict A00 105-candidate manifest remains unchanged; A00 must own any ordered migration addition and independent security/PG18 acceptance.

**Do not deploy or merge to main merely because the narrow PG18 suite passes.** Production migration, ACTIVE Exchange settlement, CASH correction, provider-free manual correction of payment method, refund/COGS parity, full P&L and final QA remain blocked.

## 6. Reproduce and handoff

Prerequisite: an **empty dedicated disposable** PostgreSQL 18 container with `postgres` superuser, database `g16qa` on local port `55581`; no existing `DATABASE_URL`/owner/PGHOST environment, no production context.

```bash
A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55581 node --import tsx scripts/a00-combined-candidate-fresh-pg18-qa.ts
AGENT_C_CORRECTION_DISPOSABLE_QA=YES G16_QA_PORT=55581 node --import tsx scripts/agent-c-g16-payment-correction-pg18-qa.ts
node --import tsx --test tests/g16-finance-period.test.ts tests/g16-finance-report.test.ts tests/report-cashflow.test.ts tests/agent06-g10-report-noncash.test.ts
npm run typecheck
npm run build
```

A00 should review this handoff together with the master tracker and Agent 1/2 stock/serial/warranty handoffs. The task branch is the source of the new candidate, **not** authority for merge-to-main or release.
