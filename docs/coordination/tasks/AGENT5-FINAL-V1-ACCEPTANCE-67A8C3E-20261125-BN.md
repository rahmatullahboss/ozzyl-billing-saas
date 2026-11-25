# AGENT 5 — Ozzyl Billing V1 Final Independent Acceptance
তারিখ: 2026-11-25 (Asia/Dhaka)
অ্যাপ্লিকেশন source SHA (QA চলাকালে অপরিবর্তিত): 67a8c3e1a1eb7abcc3d609f804176d29475e7a70
Canonical integration: integration/a00-final-complete-20261122
QA-only branch: task/agent5-final-v1-acceptance-20261125
Isolated checkout: /data/pos/ozzyl-agent5-final-v1-qa-20261125

## চূড়ান্ত সিদ্ধান্ত: NO-GO (production release HOLD)
পরীক্ষিত combined source-এ অনেকগুলো PASS থাকলেও **full V1 release certification নয়**। দুটি pharmacy whole-lot Chromium test FAIL; PostgreSQL candidate SQL-এর production admission/installation যাচাই হয়নি; physical scanner/printer/merchant UAT এবং installed production ledger/backup restore সহ final A00 authority gates বাকি। Business logic বা production branch বদলানো হয়নি।

## Final 12-area acceptance matrix

| ID | Scope | এই run-এ পর্যবেক্ষিত প্রমাণ | Status |
|---|---|---|---|
| 01 | POS billing/invoice lifecycle | Backend focused tests 156 PASS/2 SKIP; authenticated Cash Shift test বাস্তব invoice তৈরি/রিফান্ড করে; সব invoice lifecycle-এর exhaustive independent end-to-end নেই | PARTIAL |
| 02 | MUS carton/box/piece serial/IMEI | PG18 197-entry rehearsal-এ populated stock/serial parity PASS, G10 unit snapshot focused tests; physical sealed carton/IMEI scanning নয় | PARTIAL |
| 03 | Branch/warehouse/inventory reconciliation | PG18 RLS, stock parity/rollback PASS; pharmacy whole-lot browser transfer controls absent when location-ledger gate active | FAIL / HOLD |
| 04 | Finance, Cash Shift, GL, payment correction | Owner-authenticated cash refund and cash shift real PG18 PASS; accounting/cheque/full GL original-fund independent end-to-end পুরো হয়নি | PARTIAL |
| 05 | Return/refund/exchange/EMI | Actual PostgreSQL warranty exchange source/rollback/race PASS; 3 mocked immediate-refund browser tests PASS; all provider settlements not certified | PARTIAL |
| 06 | Six Warranty Exchange cases | Disposable PG18 actual zero-backed EQUAL/UPGRADE/DOWNGRADE 3/3; funded EQUAL/UPGRADE 2/2; funded CASH DOWNGRADE 500 cash + 1500 internal commit PASS; 6/6 mock Chromium previews PASS | PASS — synthetic PG18 |
| 07 | Actual authenticated Chromium Cash Refund | Real Fastify, synthetic PostgreSQL owner/cashier/foreign accounts; owner-only payout, exact drawer ৳130→৳95, other-tenant denied, no double posting; 1/1 Chromium PASS | PASS — synthetic authenticated |
| 08 | Pharmacy purchase/FEFO/sale/handover/return | 49/49 pharmacy source tests PASS including FEFO/return/quarantine; 2/2 pharmacy whole-lot Chromium tests FAIL on unavailable batch controls; no physical pharmacy merchant UAT | FAIL / HOLD |
| 09 | Backend/frontend regression | Typecheck PASS; API/Web build PASS; focused 156 PASS/2 SKIP; financial 46 PASS/1 SKIP; pharmacy 49/49; operations 18/18; selected browser only, not full unskipped suite | PARTIAL |
| 10 | Android emulator/app | Sync + package preflight PASS; debug APK and AndroidTest APK build PASS; Android emulator-5560 nine instrumentations PASS; no merchant-authenticated write, physical printer, signed release | PASS — synthetic only |
| 11 | Migration/backup/restore/recovery | Real isolated PG18 87 original + 110 candidate rehearsal PASS, 197 source checks, backup/restore/replay/drift/rollback PASS; unadmitted SQL not production-ready | PASS — rehearsal only |
| 12 | Concurrent transactions/rollback/duplicate prevention | Funded G10 source/rollback/concurrent identical key exactly one commit, cash downgrade concurrent and stale due rollback PASS; pure transaction tests PASS; all workload races not exhausted | PARTIAL |

## Exact commands and observed results

1. git cat-file -t 67a8c3e1a1eb7abcc3d609f804176d29475e7a70 → commit; git worktree add --detach /data/pos/ozzyl-agent5-final-v1-qa-20261125 67a8c3e1a1eb7abcc3d609f804176d29475e7a70 → PASS.
2. npm ci --no-audit --no-fund → PASS, 333 packages.
3. npm run typecheck → PASS, exit 0 (before QA-only adjustments).
4. npm run build → PASS, Vite web and esbuild API; nonfatal bundle size warnings.
5. npm run test:pharmacy:source → 49 tests, 49 PASS, 0 SKIP, 0 FAIL.
6. node --import tsx --test tests/finance-integrity.test.ts tests/db-transaction-failure.test.ts tests/db-transaction-policy.test.ts tests/cash-refund-payout-contract.test.ts tests/cash-shift-reconciliation.test.ts tests/g10-immutable-mus-snapshot.test.ts tests/agent3-g16-funded-downgrade-contract.test.ts tests/pharmacy-fefo-allocation.test.mjs → 47 total, 46 PASS, 1 SKIP, 0 FAIL. Skipped: real disposable PG financial-integrity drill.
7. MIG_P0_DISPOSABLE_QA=YES MIG_P0_QA_BATCH=combined MIG_P0_QA_PORT=55789 node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs → PASS. Logged 197 QA candidate+base entries, 87 original ledger unchanged, full transaction rollback, backup/restore/replay/checksum rejection. Cleanup confirmed.
8. A00_FUNDED_EXPLICIT_DISPOSABLE_QA=YES node scripts/agent3-warranty-cash-pg18-qa.mjs → PASS: 6/6 PG18 cases, actual funded downgrade 500 cash + 1500 internal, positive rollback, concurrency, role isolation. Original ledger 87 unchanged and disposable Docker destroyed.
9. node scripts/agent2-warranty-exchange-app-chromium-qa.mjs → 6/6 mocked Chromium previews PASS, NOT authenticated backend test.
10. OZZYL_RETAIL_BROWSER_QA=cash-refund node --import tsx scripts/verify-retail-qa.ts → PASS after QA-only assertion update: actual signed-in Owner synthetic PostgreSQL Cash Shift and physical cash refund 1 Chromium PASS; 1 real retail PostgreSQL test PASS, migration 87 applied then 87 skipped on replay. Unique disposable database removed. The new cash-refund QA mode provisions distinct non-superuser refund executor and never modifies production.
11. npx playwright test --config browser-tests/agent-a-immediate-refund.config.ts → 3/3 mocked frontend cases PASS, NOT actual backend refund.
12. npm run test:ops → 18 PASS, 0 FAIL.
13. Focused 26-test-file backend command (full command documented below) → 158 tests, 156 PASS, 2 SKIP, 0 FAIL; /tmp/ozzyl-agent5-final-backend-focus-20261125.log.
14. npm run mobile:android:sync → PASS; npm run mobile:android:release:preflight → PACKAGE_CONFIG_PASS.
15. ANDROID_HOME=/opt/android-sdk JAVA_HOME=/usr/lib/jvm/java-21-openjdk-amd64 ./gradlew :app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest --no-daemon → BUILD SUCCESSFUL, 144 actionable Gradle tasks.
16. OZZYL_ANDROID_QA_EMULATOR=emulator-5560 node scripts/verify-android-emulator.mjs → ANDROID_QA_PASS: 2/2 cookies restart, 1/1 native HTTPS session transport, 1/1 WebView read-only, 3/3 guest editor/print/share, camera/share checks, nine PASS lines.
17. npx playwright test --config browser-tests/g16-pharmacy-whole-lot.config.ts → **2 FAIL**: 'Batch dispatch line' and 'Batch quarantine line' absent. Current UI says 'G16 location-ledger এখনো ACTIVE। Physical count, A00 cutover ও সব writer certification ছাড়া transfer posting চালু নয়।' Do not turn the gate on without owner certification.
18. A00_FUNDED_EXPLICIT_DISPOSABLE_QA=YES node scripts/a00-funded-warranty-combined-pg18-qa.mjs → BLOCKED by old exact QA business source pin (source changed). Dedicated current agent3 PG18 execution above independently PASS.
19. A00_FUNDED_EXPLICIT_DISPOSABLE_QA=YES node scripts/agent2-warranty-app-pg18-qa.mjs → BLOCKED stale expected blob eeb6ae16… versus actual 4ee6c73f…; no business failure claim.
20. POS_RELEASE_STAGE=browser OZZYL_E2E_START_BATCH=7 OZZYL_E2E_END_BATCH=7 node --import tsx scripts/verify-pos-isolated-release.ts → initially FAIL: missing dedicated cash refund executor and unrelated catalog-import browser test requires Mailpit 55493; safe QA-only executor provision followed by passing targeted cash mode.
21. First cash-refund targeted run with executor succeeded at actual DB payout but test expected old Bengali success copy; evidence showed cash refund ৳35, drawer ৳130→৳95, event 1. Updated test expectation to current UI copy, retest PASS.
22. Legacy scripts/verify-retail-restore.ts check aborted because expected old Compose container unavailable in this isolated QA environment; targeted cash-refund mode omits **only that legacy restore step**. Separate PG18 combined backup/restore/replay PASS in item 7; do not conflate the two.

Focused 26-file backend exact command:

    node --import tsx --test --test-concurrency=2 tests/billing-discount.test.ts tests/guest-invoice-calculation-pure.test.ts tests/pos-stock-guard.test.ts tests/serial-physical-quantity.test.ts tests/serial-physical-pack-plan.test.ts tests/serial-physical-pack-sale.test.ts tests/return-stock-summary.test.ts tests/order-stock-engine.test.ts tests/order-stock-concurrency.test.ts tests/g16-branch-warehouse-contract.test.ts tests/g16-finance-origin.test.ts tests/g16-finance-period.test.ts tests/g16-stock-compatibility.test.ts tests/g16-refund-payment-allocation.test.ts tests/g16-immediate-refund-allocation-evidence.test.ts tests/agent06-exchange-atomic-workflow.test.ts tests/agent06-exchange-financial-classification.test.ts tests/agent06-exchange-partial-settlement.test.ts tests/showroom-emi-schedule.test.ts tests/showroom-emi-exchange.test.ts tests/showroom-emi-report.test.ts tests/pharmacy-sale-cost-proof.test.ts tests/pharmacy-location-fefo.test.ts tests/pharmacy-bulk-hold-evidence.test.ts tests/agent-e-joint-pharmacy-cost.test.ts tests/weighted-tracked-stock.test.ts

## Defects and prerequisites / owner handoff

- **A5-001 — G16 Pharmacy Whole-Lot UI acceptance, HIGH / HOLD.** Two real Chromium test failures at missing batch dispatch/quarantine selectors. UI reflects intentionally gated G16 location-ledger; G16 + pharmacy owner must determine whether tests are outdated or actual gated user workflow is incomplete. Do not bypass physical count/approval.
- **A5-002 — Stale funded warranty pinned QA scripts, MEDIUM QA maintenance.** Two older wrapper scripts reject newer combined source; working current agent3 live-PG18 synthetic equivalent independently covers all six. Refresh pins only after authorized current-source review, never silently relax SHA checks.
- **A5-003 — External/production release gates, CRITICAL.** 110 unnumbered SQL candidates QA_ONLY, canonical numbering/admission and production rehearsal still A00-governed. Verify installed source/target 87 entries against live ledger **read-only**, full backup including media and reversal, signoff and signed release. No production schema migration executed.
- **A5-004 — Missing physical/merchant acceptance, CRITICAL.** Real connected serial/IMEI scanner and sealed carton/box scan, ESC/POS/thermal printers, branch handover, supplier physical return, actual payment provider settlement, merchant workflows and Android release signing remain NOT TESTED.
- **A5-005 — Coverage debt, MEDIUM.** Two focused backend skips, one financial-integrity drill skip, no full new-source unskipped browser/backend exhaustive matrix. The first generic batch also failed catalog-import due to absent local Mailpit, not an assertion about catalog business logic.
- **A5-006 — Legacy isolated restore runner assumes Compose container, MEDIUM QA maintenance.** New dedicated cash browser mode intentionally skips only this obsolete helper; separate isolated combined migration backup/restore is successful, yet live full media/DB offsite recovery remains NOT TESTED.

## QA-only changes in this branch

- browser-tests/cash-shift.spec.ts: accept current Bengali cash payout success message; does not loosen payout/money assertion.
- scripts/verify-retail-qa.ts: add narrowly scoped cash-refund QA mode using existing secure ephemeral PG18 + dedicated restricted executor account; skip incompatible legacy restore **only for this mode**, with independent combined restore already evidenced. Existing mode behavior unchanged.
- This markdown evidence file only. **No application business source, migration SQL, integration branch or live production DB changed.**

A00 owns merging QA-only changes if desired, defect correction coordination, final integration, migration authorization and deployment.
