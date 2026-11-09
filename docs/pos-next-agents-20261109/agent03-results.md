
# Agent 03 — G03 Physical CASH Refund Evidence: Implementation & QA Handoff

**তারিখ:** 2026-11-09, Asia/Dhaka  
**Repository:** rahmatullahboss/ozzyl-billing-saas  
**Role:** IMPLEMENTER ONLY (no review/integration/production)  
**Task branch:** task/pos-agent03-drawer-refund-evidence-20261109  
**Exact frozen base:** fb97c1e73182af7f1d0ae68a7befb9d2ac870d93  
**Fully tested implementation code SHA:** 55e7e561aa8903088b8ae13aa545cc8455fe966d  
**Verified GitHub main:** ab8df8bcef2692f4a9b188c126c77ea268686410 (unchanged)  
**Status:** LOCAL CANDIDATE; INTEGRATION/RELEASE HOLD. This report is a documentation-only follow-up commit.

## Business contract

Existing refund_records, including method CASH, are RECORDED ONLY. A return, credit or refund record alone never decreases till cash and never proves a bank/mobile/provider settlement. The new operation can only be requested by an authenticated active shop OWNER after actual physical cash has been handed to the customer, from a specific currently OPEN physical shift.

Refund source identity is refund_records.id, NOT invoice ID: one invoice may have several recorded refunds from distinct partial returns. V1 supports **one full physical CASH disbursement per eligible original refund ID**, not cash instalments. Different source IDs may independently disburse; one source ID cannot disburse twice or across shifts. Original refund_records.recorded_only stays TRUE and original payments, expense, bank, stock and recorded refund reports are not rewritten.

Historical unsourced manual CASH_PAID_OUT might already have been used for a refund. This cannot be inferred from reason text and is not backfilled. Owner UI warns to reconcile past movements before confirming.

## New endpoints and UI

- GET /api/shops/:shopId/cash-refunds/physical-status — OWNER-only recent recorded CASH refunds, with separate cashPhysicallyDisbursed status.
- POST /api/shops/:shopId/cash-shifts/:shiftId/refund-payouts — OWNER-only, CSRF-guarded; independent 16–100 character idempotency key. Body has refundRecordId, exact integer-poisha amountMinor string, confirmed:true, 5–300 character reason, optional reference.
- Fresh 201 and same-request replay 200; response contains payoutId, drawerEventId, shiftId, original refund ID, actual timestamp, cashPhysicallyDisbursed:true, originalRefundRecordedOnly:true, bankSettlementVerified:false and expensePosted:false.
- web/retail/CashRefundPayout.tsx displays recorded-only vs physically paid; Owner must explicitly confirm, cashier action is absent and API refuses cashier. Cash Shift now separately shows cashRefundsMinor.

## Forward-only migration 038 and transaction guarantees

Only sql/038_physical_cash_refund_evidence.sql is added. Migration manifest appends 038 after 037. All migration files 001–037, including canonical 031_label_print_preferences.sql, are untouched.

New cash_refund_payouts has same-shop composite refund and shift FKs, UNIQUE(shop_id,refund_record_id), exact money, Owner actor, CASH-only method, immutable timestamp/reason/reference, FORCE RLS, and runtime SELECT-only grants (no direct app-role INSERT/UPDATE/DELETE). A DEFERRABLE FK requires the matching cash_drawer_events row with the **same id** before transaction COMMIT.

038 extends cash_drawer_verify_source() through CREATE OR REPLACE, preserving 037's original CASH_SALE / CASH_COLLECTION source checks and Owner manual adjustment checks. CASH_REFUND requires the exact payout ID, active Owner, matching original CASH refund, source amount, cashier, shift, reason/reference and timestamp. Existing 036 open-shift trigger and immutable closed-shift snapshot remain.

The API uses one scopedTx: revalidate active Owner/subscription, claim and lock an independently hashed idempotency key, lock source refund, lock shift, calculate current expected till cash using exact nonnegative integer/numeric arithmetic, then insert payout + sourced CASH_REFUND event + audit + idempotency response. It rejects unsupported partial/overpayment, insufficient available drawer cash, duplicate across shifts, stale/closed shift and invalid source; any exception rolls back every effect.

**Security review limitation:** The SECURITY DEFINER posting function independently checks a real active Owner UUID and scoped tenant, but the generic application DB role can invoke that function if arbitrary SQL execution is compromised. Actual HTTP actor-to-Owner binding is enforced by the API, not a separate cryptographic DB identity. Direct app-role table/event INSERT spoofing fails, but this alternative function-call trust boundary requires an independent security review before any production GO.

## Changed paths (exact frozen-base diff)

| File | Change |
| --- | --- |
| sql/038_physical_cash_refund_evidence.sql | New additive immutable physical payout schema, source guard and posting function |
| src/migration-manifest.ts | Append 038 only |
| src/retail/cash-refund-payout-routes.ts | New Owner API/status/idempotency/scoped transaction |
| src/retail/cash-shift-routes.ts | Minimal registration hook |
| web/retail/CashRefundPayout.tsx | New Owner confirmation and legacy warning |
| web/retail/CashShifts.tsx | Owner action and refund metric |
| tests/cash-refund-payout-api.test.ts | Disposable PG18 adversarial API/SQL/concurrency/rollback |
| tests/cash-refund-payout-contract.test.ts | Static schema and source invariants |
| tests/cash-shift-api.test.ts | Preserve negative rejection with new 038 error wording |
| tests/pos-next-migration-collision.test.ts | Existing 4 tests still work after 038 append |
| browser-tests/cash-shift.spec.ts | End-to-end recorded-only → physical payout → close |
| scripts/verify-purchase-receiving-qa.mjs | Disposable forward/replay and finance/RLS regressions |
| docs/pos-next-agents-20261109/agent03-results.md | This report and preserved 28-case design matrix |

No src/app.ts, original refund writer, 031–037 SQL, production bank/expense writer, main or production runtime changed.

## Exact LOCAL QA evidence on code SHA 55e7e561aa8903088b8ae13aa545cc8455fe966d

Testing checkout: /data/pos/ozzyl-billing-migration-collision-qa-20261109; detached exact code SHA, synthetic disposable PostgreSQL 18 only.

| Test / command | Observed result |
| --- | --- |
| node --import tsx scripts/verify-purchase-receiving-qa.mjs | PASS: 34 migrations applied, replay 0 applied / 34 skipped, DB dropped |
| G01/G03 + refund/finance/RLS suite in same command | 53 tests: **51 PASS, 0 FAIL, 2 SKIP** |
| Two SKIP reasons | R10_BROWSER_QA=1 matrix and R10_SPECIALIZED_QA=1 specialized suite are intentionally separate opt-in gates |
| node --import tsx --test tests/pos-next-migration-collision.test.ts tests/cash-refund-payout-contract.test.ts | 8/8 PASS, 0 FAIL/SKIP (prior code SHA; later changes limited to tests/UI) |
| POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts | PASS: TypeScript, PG permissions preflight, stock 8/8, operations 18/18, Vite/API build |
| POS_RELEASE_STAGE=browser with OZZYL_E2E_START_BATCH and END_BATCH both set individually to 1,4,17,18,20,21 | Six isolated batches; 2/2 each, **12/12 browser spec files PASS** |
| npm run build (earlier code SHA, reconfirmed by core stage on final code) | PASS; nonblocking existing large-chunk warning |
| Four offline finance/refund source tests without disposable DB | 16 total: 11 PASS, 5 SKIP by strict DB environment guard; the disposable runner separately exercised finance/RLS |

No GitHub CI, live DB, external provider, payment gateway, production migration or deployment was used.

## Original 28-case design — preserved with coverage status

| ID | Intended scenario | Actual coverage |
| --- | --- | --- |
| U01 | Recorded-only refund must not change drawer cash | PASS |
| U02 | MANUAL_BANK / MANUAL_MOBILE source must not be cashed out as CASH | MANUAL_BANK denied; MOBILE not separately tested |
| U03 | Credit-only partial return with no refund source ineligible | Source design only; dedicated case not run |
| U04 | Distinct partial return refund IDs on one invoice separately eligible | Supported by ID/FK design; exact two-partial-returns case not run |
| U05 | Owner/full amount/OPEN cash-sufficient posts payout+event+audit+idem | PASS |
| U06 | Concurrent same-key/body retry yields 201+200, same event | PASS |
| U07 | Same key different payload conflict | PASS |
| U08 | Same refund, different key or shift cannot duplicate | PASS |
| U09 | Zero/negative/decimal/unsafe monetary input rejected | Zero/decimal and strict schema checks; exhaustive variants not separately run |
| U10 | Partial or excess payout rejected | PASS |
| U11 | Insufficient till cash rejected | PASS |
| U12 | Exactly equal remaining drawer cash reaches zero | PASS |
| U13 | Cross-shop source/shift/cashier mismatch denied | PASS, RLS/role |
| U14 | Cashier or revoked/demoted Owner forbidden | Cashier and foreign denied; mid-flight role revocation not separately run |
| U15 | CLOSED/missing/concurrently closing shift cannot be mutated | PASS, closing race |
| U16 | Direct unsourced CASH_REFUND SQL insert rejected | PASS |
| U17 | Forged event source/amount/actor/shift must reject | Static guard + original G03 SQL negatives PASS; not every combination explicitly executed |
| U18 | Payout without matching event cannot COMMIT | Deferred FK implemented; malicious standalone COMMIT not separately tested |
| U19 | UPDATE/DELETE of payout, source or historical event rejected | PASS |
| U20 | Two source payouts racing for insufficient shared drawer cash | PASS |
| U21 | Different idempotency keys racing for same refund | PASS |
| U22 | Rollback after evidence write removes all effects | PASS |
| U23 | Rollback after event/audit removes all effects | PASS |
| U24 | Tenant B app-role context cannot SELECT tenant A evidence | PASS |
| U25 | Closed counted snapshot immutable, no late payout | PASS |
| U26 | Bank/mobile receipts, original recorded refunds and expenses not re-posted | PASS source isolation; no external provider certification |
| U27 | Legacy unsourced CASH_PAID_OUT never auto-backfilled or inferred | UI warning present; physical merchant reconciliation NOT TESTED |
| U28 | Original 27 G01/G03 tests + migration replay, TS/build and browser | Expanded 53-test local run + selected browser 12/12; FULL matrix still OPEN |

Design matrix intentionally reports partial coverage honestly rather than labeling all 28 cases independently PASS.

## Release HOLD / outstanding evidence

Independent finance and security code review is still required, particularly generic app-role SECURITY DEFINER callable boundary. Complete native finance tests, full browser matrix, production-copy migration rehearsal and independent full DB+private media backup/R2 restore are not certified. Actual shop-floor drawer hardware and merchant UAT, shared physical tills and reconciliation of historical unsourced manual adjustments are NOT TESTED. No physical delivery of banknotes is inferred from software; only Owner confirmation records the event.

Agent04 remains schema HOLD until Master Coordinator integrates this isolated candidate and allocates its next unique forward migration. Only A00 Master Coordinator performs branch review, conflict resolution, main integration, restored-data rehearsal and GO/HOLD decision. **No main merge, production migration, deploy or live database mutation performed by Agent03.**
