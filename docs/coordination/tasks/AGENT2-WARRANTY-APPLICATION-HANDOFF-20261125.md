# Agent 2 — warranty exchange application handoff (25 November 2026)

## Scope and authoritative base
- Repo: `rahmatullahboss/ozzyl-billing-saas`.
- Started from A00 integrated `97db50d44d82ca0a2df8c1dc4d8b8a34c7a43417`.
- Working branch: `task/agent2-warranty-exchange-app-final-20261125`.
- This is **source/QA handoff only**, not owner-approved production migration or deployment.

## Executable application implementation
- Original owner-scoped `warranty-routes` now registers an original-composer-based, single-`scopedTx` `POST /claims/:claimId/exchange` and immutable receipt recovery `GET /claims/:claimId/exchange-receipt`.
- `WarrantyExchangePanel` is mounted from the existing Warranty Management approved exact-serial claim. Exact 8-field quote witness, Equal/Upgrade/Downgrade, replacement serial/location, actual customer collection, signed original/new EMI, owner authorization, progress, errors, persisted opaque idempotency pointer, receipt and manual recovery are implemented.
- Original G10/G16 stock/serial/payment/EMI/warranty writers remain the only monetary and physical authorities. No parallel ledgers, stock service, or refund credit.
- Receipt verifies the original resolved warranty event, physical return and delivered replacement invoice, not cached idempotency JSON alone.
- Original claim history now exposes committed replacement return/invoice/serial links (with schema-compatible row JSON extraction).
- Quoted money is rechecked inside the original protected compositors before any writes.

## Verified QA (disposable, not production)
- `node --import tsx --test tests/g16-warranty-exchange-financial-witness.test.ts tests/g16-warranty-exact-unit-preflight.test.ts`: **25/25 PASS**.
- `node scripts/agent2-warranty-exchange-app-chromium-qa.mjs`: **6/6 mock UI previews PASS**; funded cash downgrade blocked; one simulated post receipt. This is not real database E2E.
- `npm run typecheck` and final `npm run build`: PASS after original claim history readback integration.
- `env A00_FUNDED_EXPLICIT_DISPOSABLE_QA=YES node scripts/agent2-warranty-app-pg18-qa.mjs`:
  - Fresh Docker PostgreSQL 18; pinned original 87 migration journal + 110 candidate rehearsal; additional original protected G10/G16 candidate SQL applied only in disposable QA.
  - Zero-paid-backed Equal/Upgrade/Downgrade **3/3 atomic commit PASS**.
  - Funded Equal/Upgrade **2/2 atomic commit PASS**.
  - **Authentic Chromium on configured APP_ORIGIN + actual owner cookie + Fastify/PG18 Funded Equal COMMIT PASS**; original receipt GET, same-key replay, hash-mismatch 409, cashier 403, exact warranty event history readback PASS.
  - Funded Upgrade interruption rollback/concurrency exactly-one-COMMIT PASS. Protected source/owner/EMI checks PASS; original migration ledger unchanged.
  - Authenticated public Funded Downgrade with 500 minor-unit actual cash payout requirement correctly returns **409 G16_WARRANTY_CASH_REFUND_EXECUTOR_PENDING**. No cash payout is represented as completed.
  - Disposable container destroyed on runner completion.

## Remaining release blocker — Agent 3/A00
A physical CASH refund for the funded downgrade example (original sale 5000 minor; paid 2000; new price 1500; internal credit 1500; **real customer payout 500**) is **not implemented by the currently integrated original restricted 038 executor**. Agent 3's `origin/task/agent3-funded-downgrade-20261125` at `42668a5cf32395e5a815525af1c6efabedee23e3` introduces conservation/evidence checking and two-source allocation contracts, but not actual restricted same-transaction payout execution.

Do **not** enable downgrade POST by changing a boolean or fabricating an EXCHANGE_CREDIT, generic refund or drawer entry. Agent 3 must complete original authorized shift/drawer disbursement with atomic reconciliation, rollback, concurrency and duplicate prevention; A00 must certify its original restricted transaction and then integrate it into the existing composer and current API route, preserving same-key receipt semantics. Re-run real PG18 authenticated Chromium downgrade before calling six of six PASS.

## A00 actions
1. Merge/cherry-pick tested Agent2 application branch into latest A00 integration in the standard integration order.
2. Coordinate final original restricted payout contract with Agent3; do not deploy funded cash downgrade until certification.
3. Re-run the branch's focused unit tests, production build, disposable PG18 runner and genuine Chromium regression, then conduct owner-approved release review.
