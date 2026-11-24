# Agent 3 — Cash Shift Original Correction Presentation Hardening

Date: 2026-11-24, Asia/Dhaka. Repo: rahmatullahboss/ozzyl-billing-saas.

Base: task/agent3-cash-original-correction-20261123 at 56854b1681bff763801c20fad61af1c724c985cc; canonical A00 remains 4bc3a5cfc1c6bab08db1870962e630827858719f at review. This task is isolated, UI and source-test only, no database writer, SQL migration, Android-native code, schema change or production deployment.

## Source-first finding

The existing original drawer read API already returns the QA-only 111th event kind CASH_RECORD_CORRECTION and correctly nets it out of cash shift collected balance. However the existing React CashShifts.tsx event list used the final fallback label shift.refundEvent for every unknown event kind and treated only CASH_REFUND and CASH_PAID_OUT as negative. Thus an actual original CASH_RECORD_CORRECTION appeared as a fabricated positive CASH refund. This is not just cosmetic: source money direction and evidence category were contradicted in the owner/cashier shift history.

## Exact implementation

- Reuse existing CashShifts component and existing i18n catalog. Add a small pure source-to-presentation mapping web/retail/cash-shift-event-presentation.ts for 6 original event kinds; correction = negative signed recording adjustment with an explicit **not a refund** label in Bangla/English.
- Unknown future event kinds are marked '?' / review required; NEVER assign them a positive cash or refund label by default.
- Supplier original cash payout/topup labels and all six existing event sign policies preserved.
- No financial amount, cash drawer SQL, event, write, shift authority or other merchant business state changed.
- Shared Vite Web/Capacitor Android uses the same React view; any future signed Android bundle still requires A00 release checks.

## Risk-based exact tests

- node --import tsx --test tests/cash-shift-event-presentation.test.ts = 2/2 PASS, validates all six signed directions, explicit correction-not-refund BN/EN and unknown fail-visible marker.
- npx playwright test -c browser-tests/agent3-cash-shift-event.config.ts = 2/2 real Chrome PASS at 390x844, using isolated mocked read API: original +৳200.00 collection paired with -৳75.00 correction, no refund label; unknown event shows ?৳5.00, never fabricated plus.
- npm run typecheck = PASS.
- node --import tsx --test tests/cash-shift-event-presentation.test.ts tests/cash-shift-reconciliation.test.ts tests/g16-finance-period.test.ts tests/g16-finance-report.test.ts = 19/19 PASS, 0 fail, 0 skip.

Database mutation/regression not rerun: none of the original PG18 functions, financial schema, source writer or backend query changed. Prior exact source proofs retained in PR #127. Device and live acceptance NOT claimed.

## Limitations and A00 requirements

1. This is STACKED on PR #127 (itself stacked on PR #126); integrate in order with exact source diff and independent review, no blind remerge or prod SQL.
2. Important scope boundary: existing source CASH correction command and its authenticated review currently apply to the original TRACKED-order CASH_COLLECTION path. Ordinary immediate retail CASH_SALE invoices are **not** accepted by the current G16 tracked-order-only correction writer; do not claim all original cash sales can be corrected. A00 must classify this separately against the V1 full requirement and assign a safe original retail writer path if in scope.
3. ACTIVE G16 serial/warranty/exchange physical money transaction, merchant WAC opening, audited net P/L and real hardware remain V1 HOLD, irrespective of this UI PASS.
