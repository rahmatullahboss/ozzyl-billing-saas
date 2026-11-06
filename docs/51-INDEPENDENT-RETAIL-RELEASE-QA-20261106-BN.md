# Independent QA — Ozzyl Billing Customer / Credit / Delivery RC
Date: 2026-11-06 (Asia/Dhaka)
Base RC: 9baa2251f340bc31bf815e6612ac87ef7290c5b1
Reviewer worktree: /data/pos/ozzyl-billing-orders-independent-qa
Branch: qa/order-credit-independent-final-20261106

## Scope and separation
- Independent review of an existing integration candidate rather than its original development worktree.
- Fastify/React/PostgreSQL only; no Hono, no extra service/ledger/worker.
- No production writes, customer invoices, payment/stock changes or DB upgrades executed by this QA.
- The candidate's **production source** is unchanged; the QA correction adjusts only synthetic fixtures and ephemeral-database runner.

## Findings and correction
The existing committed candidate passed TypeScript and bundle build, but an independent *full* temporary PostgreSQL run initially found five FAIL:
1. `tests/billing-discount.test.ts` – old fixture sent no required `customer` for paid checkout.
2. `tests/retail-refund-api-integrated.test.ts` – same missing customer.
3. `tests/retail-regression.test.ts` – concurrent sale and retry fixtures missing customer.
4. `tests/retail-stock-alerts.test.ts` – stock Sale/VOID fixture missing customer.
5. `tests/order-delivery-api.test.ts` – default isolated test port 55502 did not target runner's disposable random DB.

Fixes: add valid Bangladesh name/mobile to **QA-only** bill fixtures; keep invalid discount, retry and refund assertions intact. Set `ORDER_AGENT01_QA_PORT=55492` only in `scripts/verify-retail-qa.ts` random-db context; the runner still creates and drops a uniquely named `ozzyl_r08_qa_*` database in `finally`. Added `OZZYL_RETAIL_BROWSER_QA=tracked` for rate-limit-safe tracked-order/browser acceptance.

## Fresh independently executed evidence
- `npm ci --no-audit --no-fund`: PASS.
- `npm run typecheck`: PASS.
- `npm run build`: PASS; Vite main JS approx. 612.11 kB, split recommendation not a release blocker.
- `npx tsx scripts/verify-retail-qa.ts`: **94 PASS, 0 FAIL, 4 environment SKIP**, migration applied + replayed, local disposable export/restore PASS (**21 tables, 16 forced-RLS**).
- `OZZYL_RETAIL_BROWSER_QA=1 npx tsx scripts/verify-retail-qa.ts`: repeats 94/0/4, **17/17 Chrome PASS** across 3 independent rate-limit-safe browser batches.
- `OZZYL_RETAIL_BROWSER_QA=tracked npx tsx scripts/verify-retail-qa.ts`: repeats 94/0/4, **6/6 Chrome PASS** for advance, 2-stage handover, installments, A5 saved settings, overdue/overpayment replay, tenant denial, cashier owner-only finance, customer directory, 320/390px mobile.
- `npm run test:ops` and specialized R02/R06/R09 are separately reported by candidate authors; rerun if required for final combined source.
- No permission, checkout schema, subscription rules, customer mandatory fields, accounting, stock or historical records were weakened.

## Independent code review
- Order routes recheck active membership and subscription for writes, and OWNER for finance/export/handovers, allowing cashier only own same-day order detail.
- Exact poisha, idempotency fingerprint and single tenant transaction govern initial/deferred money; reject overpayment.
- Physical stock, reservations and handovers remain distinct; stock engine locks canonical product rows.
- Ordinary full-paid immediate checkout remains the default workflow, advanced order flow explicitly optional.
- Report uses payment received date, separate invoiced/collected/due labels. Full historical refund-date cash-flow separation remains OPEN F4 and must not be advertised as a complete financial GL.

## Limitations / deployment gate
- Four remaining SKIPs are separate opt-in R10 browser/specialized checks; not PASS. The relevant tracked/browser suites were exercised directly above.
- A shared long-lived local QA database can report missing `handover_read` grant despite having a complete migration history. This independent run uses a **fresh disposable DB** where grants and migration replay pass; investigate stale shared QA state separately, never override/repair production rights merely to satisfy the old shared DB.
- The production SQL 022/023 and new versioned migration engine require *fresh encrypted production R2 backup, remote checksum, independent restored-production-copy migration twice, financial/RLS/grant fingerprints, rollback image* before deployment.
- Nonempty private media restore, real POS physical printer margin/printhead and RTO/PITR remain unproven in current real media snapshot.
- This is independent **code/QA acceptance** for the exact reviewed application source, not verification that production schema has been migrated or application deployed. Re-run appropriate gates if candidate changes.

Status: QA correction PASS on isolated source; do not claim production delivery until release gates run.
