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

**Additional verified posting (manual method reclassification):** `POST /api/shops/:shopId/orders/:invoiceId/payment-correction-review/:reviewId/post-method` accepts an owner-approved, snapshot-bound review with `targetMethod` in `MANUAL_BANK` / `MANUAL_MOBILE`. A second narrow SECURITY DEFINER writer atomically appends **an equal and opposite pair** (−old recorded method, +new recorded method) to the same `invoice_payments` journal. It links the negative leg to the original payment/review and the positive leg to the negative row. `paid_minor` and due do **not** change; only the invoice revision timestamp fences stale reviews. These are *recorded-method corrections only*, not transfers, external reversals or bank settlements. A subsequent reclassification can use the positive leg as an independently allocatable refund source.

**Customer receipt safety:** The positive reclassification leg is excluded from customer-printable `orderDetail.payments` to prevent a second fake collection receipt. The real original payment stays printable; the authorized owner sees both correction legs in the immutable Payment Correction review history. The refundable-source worklist still includes the replacement positive leg, and history completeness compares against real positive journal sources rather than against printable receipts.

**Deliberate safety limits:** CASH payment corrections, physical cash disbursement, external refund, actual financial transfers and overcollection corrections are **not** enabled here. No new bank account/deposit workflow or secondary ledger has been created.

## 2. Current task-completion mapping (owner mandatory items)

| IDs | Requirement | Evidence / outstanding |
|---|---|---|
| 1 | Recover Agent C | Existing G10/G16 finance + original stock/refund reports reviewed and reused; no duplicate ledger |
| 2–4 | Actual correction, compensating postings, immutable source | **PG18 PASS for original manual noncash amount reduction and recorded-method reclassification**; other methods remain open |
| 5 | Wrong amount **and wrong method** | **PARTIAL**: wrong amount reduction and **manual BANK↔MOBILE** reclassification posted; CASH change, extra collection and other methods **OPEN** |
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

- `sql/candidates/g16_payment_correction_non_cash_posting_UNNUMBERED.sql` — proposed append-only signed compensation, no-login writer, trigger/ACL, refund allocation cap; now explicitly rejects method-review reuse.
- `sql/candidates/g16_payment_method_reclassification_UNNUMBERED.sql` — additive post-first-candidate method correction, paired replacement positive leg and narrow owner-authorized source-linked writer; QA-only.
- `src/branch/g16-payment-correction-review.ts` — exact snapshot/current-source validation, linked posting and receipt history.
- `src/order-delivery-routes.ts` — authenticated owner-only idempotent POST endpoint.
- `src/order-delivery-repository.ts` and `src/branch/g16-tracked-refund-allocation.ts` — exclude fake printable positive reclassification receipts, preserve original payment history and use independent positive-source count for complete refund attribution; subtract corrected amounts from refunded source availability.
- `src/branch/g16-finance-period.ts`, `src/branch/g16-finance-report.ts` and `src/report-cashflow.ts` — signed *recorded manual* corrections in reports, while counts/physical cash/refunds retain existing restrictions.
- `web/retail/PaymentCorrectionReview.tsx` — owner review type selector: wrong amount vs wrong recorded method, distinct idempotent posting buttons, paired immutable receipts; CASH posting deliberately unavailable.
- `scripts/agent-c-g16-payment-correction-pg18-qa.ts` — disposable PG18 actual HTTP + database commit/rollback/replay/concurrency/tenant/refund/reconciliation acceptance.
- `tests/g16-finance-period.test.ts` — signed recorded-manual negative daily event without fake cash movement.

## 4. Verified local acceptance (disposable PG18 only)

- Dedicated disposable container `ozzyl-agent3-method-qa-20261123` (and predecessor `ozzyl-agent3-correction-qa-20261123`), loopback `127.0.0.1:55581`, database `g16qa`. Not connected to the deployed POS database. Remove container after tests.
- Baseline **87** canonical migrations + **105** previously tracked unnumbered schema candidates staged successfully. The new candidate was applied **in disposable QA only**, without touching `schema_migrations`.
- Original manual recording **200** → source-linked correction **−75** → invoice recorded paid **125**, due **75**. Original row unchanged, audit count exactly one, cash drawer count unchanged.
- Repeated same key returns identical receipt; second different key denied; posted review cannot be withdrawn.
- Wrong-shop, cashier and over-allocation refund attempts rejected.
- Forced transaction rollback leaves original recorded due, payment row count and audit history unchanged.
- Concurrent distinct-key posts of one second review: **one commit; one rejection**. New paid **100**, exactly two total correction receipts.
- Original branch finance report reflects corrected net recording; no fake physical refunds.
- A genuine previous-day manual collection corrected on the next day yields a signed negative current-day report (−150 minor units in the synthetic cohort). Both order summary and branch-period report agree; no physical refund is fabricated.
- Method BANK→MOBILE synthetic 120 invoice: −70/+70 canonical pair, **paid=120/due=0 unchanged**, one original customer-printable receipt, separate immutable replacement and audit evidence, source-refundable remaining 50 and 70, branch method attribution −70/+70, no drawer movement.
- Second method MOBILE→BANK from a replacement source: −30/+30; **5** canonical journal rows but still exactly **one printable original receipt**; source refund remainder 50+40+30=120; independently concurrent attempts commit exactly one pair.
- Deliberately aborted third-generation method reclassification leaves invoice revision, five journal rows, audit count and paid unchanged (rollback proven). CASH target and same-method target denied; cross-tenant/cashier and stale/duplicate posting denied.
- `node --import tsx scripts/agent-c-g16-payment-correction-pg18-qa.ts` completed PASS with `AGENT_C_CORRECTION_DISPOSABLE_QA=YES G16_QA_PORT=55581`.
- Targeted **15/15 unit tests PASS**; `npm run typecheck` **PASS**; `npm run build` **PASS**. Existing Vite chunk-size warning is nonblocking.
- **Broad `npm test` is NOT GREEN** on this workspace: 1,557 tests, **1,482 PASS / 17 FAIL / 58 SKIP**. Most failures report `ECONNREFUSED` on unrelated dedicated QA ports (`127.0.0.1:55492`, `:55502`); a smaller set fails on existing `electronics_serial_units` mock SQL or `Invalid time value`. These are NOT certified as regressions or as unrelated without further reproduction. A00 must restore needed test DB fixtures and independently repeat the full suite before release. Do not misrepresent isolated finance passes as a full-suite PASS.

## 5. Migration admission gate (A00 owns)

This SQL is **UNNUMBERED**; it is **not** a production or registered migration. A00 must independently assess: function owner/no-login ACL/SECURITY DEFINER and RLS, SQL trigger role lineage, signed correction compatibility across every legacy `invoice_payments` reader and full/partial refund path, manual collection-only semantics, cross-branch event attribution, and historical/reporting dates. The previous strict A00 105-candidate manifest remains unchanged; **both new correction candidates are unnumbered** and must be evaluated in order (amount-correction first, method-reclassification second). A00 must own any ordered migration addition and independent security/PG18 acceptance. The master tracker does not exist on this task branch; its authoritative copy resides on the integration branch, so A00 must reflect the statuses there.

**Do not deploy or merge to main merely because the narrow PG18 suite passes.** Production migration, ACTIVE Exchange settlement, CASH correction, non-manual payment-method correction, refund/COGS parity, full P&L and final QA remain blocked.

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
