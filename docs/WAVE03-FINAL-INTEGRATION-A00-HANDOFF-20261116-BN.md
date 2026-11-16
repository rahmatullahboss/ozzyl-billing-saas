# WAVE-03 — Latest-main reconciliation, isolated QA and A00 handoff

**Date:** 2026-11-16
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Task:** `task/wave03-final-integration-20261116`
**Baseline:** `origin/main@58977612f274a9f42e10a4d84e90714545a99ad2`
**Prior A00 review:** PR #52, `integration/a00-pos-wave3-review-20261116@fb220c32f7bb9fa61903dbd409ba1f3c8e24a4d3`
**First isolated merge rehearsal:** `d05aa32310443ad479085caee7ce730637ca2477`
**Final candidate:** this task branch's current `HEAD`; obtain full SHA after the scope-exclusion commit.
**Disposition:** **A00 REVIEW CANDIDATE / PRODUCTION HOLD**. No independent main merge, numbered migration registration, or deploy.

## বাস্তবে যা ইন্টিগ্রেট করা হয়েছে

- Latest canonical main-ভিত্তিক clean independent task worktree-তে PR #52-এর reviewed source **zero merge conflicts**-এ এনেছি। Wave-2 G12 held-cart/MUS revision এবং RI/marketing contract preserve করা হয়েছে।
- **RI:** `src/retail/cogs-physical-evidence-audit.ts`, `src/retail/cogs-evidence-routes.ts`, `src/retail/ri06-verified-margin-service.ts`, `src/retail/ri06-period-comparison.ts`, `src/retail/ri06-daily-monthly-service.ts` এবং existing Owner panels। Purchase/receipt/pack origin এবং source valuation evidence দেখানো হয়; synthetic historical costs নিষিদ্ধ; original recognized negative gross margin preserve; UNKNOWN source হলে full-shop amount null/UNKNOWN; 180-day >1,000 invoice হলে `TOO_LARGE` এবং no false complete total/CSV।
- **G11 Campaign:** existing editor, STOP/verified consent, schedule/policy/queue, `src/g11-durable-worker.ts`, official provider boundary and `sql/candidates/agent09m_g11_campaign_completion_m5.sql` source-only candidate। Per-shop budgets, quiet hours, lease/start fence, unknown-acceptance no auto resend, cancellation, cross-shop restrictions and reports integrated, **real channels OFF**।
- **G15:** shared React/Capacitor frontend nonfinancial IndexedDB draft, exact original UUID, revision/CAS, same-ID recovery, revoked-session/shop-switch invalidation, stock/price/product recheck, G12 Hold-only handshake, and **no automatic invoice/payment/stock posting**। `VITE_OZZYL_G15_OFFLINE_ENABLED`, `OZZYL_G15_OFFLINE_ENABLED`, `OZZYL_G12_HOLD_ENABLED` remain OFF unless explicitly authorized.
- **Scope safety:** Stacked PR #52 brought unrelated unregistered G13 `074` finance migration, routes, UI, tests and docs. These have been **excluded from this task branch**; baseline G13 contract/tests restored and Web/API registration removed. Existing historical numbered migrations and checksums unchanged. G13 ownership remains with Wave-2/A00.

## Fresh combined-source QA (local-only, no production mutation)

| Gate | Observed result |
| --- | --- |
| `npm ci --ignore-scripts --no-audit --no-fund` | PASS |
| `npm run typecheck` | PASS, including **after G13 scope exclusion** |
| `npm run build` | PASS, including after exclusion; pre-existing Rollup annotation/size warnings |
| Focused RI/G11/G12/G15 unit/API suites on initial combined source | **77 PASS / 1 SKIP / 0 FAIL**; SKIP was deliberately guarded PG test |
| Revised scope regression: G13 baseline + G11/G15/RI | **32 PASS / 0 FAIL / 0 SKIP** |
| G12/G15 native disposable PostgreSQL 18, `scripts/agent06-g12-070-pg18.mjs --isolated-only d05aa32310443ad479085caee7ce730637ca2477` | **18 named PASS**; 72 canonical migrations + provisional 070 on disposable DB; FORCE RLS, same-ID CAS/replay, revocation, cross-shop and financial writer absence |
| RI `scripts/verify-agent07-margin-pg18.mjs` | **PASS**, canonical 72 fresh + 72 replay, real two-shop/Owner/Cashier deny, supplier-return/full-REFUND UNKNOWN, negative margin, inspected RETURN; 1,200 extra invoice limit |
| G11 PostgreSQL 18 M3/M4 candidates + M5 candidate, sequenced QA | **PASS** M3/M4 baseline, owner runtime, M5 runtime, M4 runtime with M5 schema, 41 concurrency assertions (20-way send CAS, STOP/cancel races, UNKNOWN hold, tenant isolation), **0 outbound messages** |
| Chromium IndexedDB offline/reload/PII | **6/6 PASS** |
| Chromium React account switch/review/late response | **7/7 PASS** |
| RI exact-cost Chromium | **2/2 PASS** |
| G11 owner campaign Chromium | **7/7 PASS** |
| Actual Android native force-stop / WebView reload | **NOT RUN**, Android SDK `adb` is absent in available workspace; native device/emulator acceptance still required |

**G11 dependency finding:** M4-only runtime execution against a database without M5 failed on missing `send_started_at` because combined worker expects the M5 lease fence. On a fresh disposable PG18, apply existing canonical 72 + M3 + M4 + M5 before the combined runtime tests: all M3 owner, M5, M4 and race checks PASS. A00 must register/approve these in dependency order and verify no partially migrated runtime can dispatch. M4 rerun on a previously failed dirty synthetic fixture also produced a duplicate QA phone; this is fixture reuse, not a production signal. Fresh QA instance was successful. Disposable PG containers were stopped/removed.

**RI scale evidence (not full-report throughput):** In the isolated 1,202-invoice fixture, tenant 180-day invoice `COUNT` used `invoices_shop_date` **Index Only Scan**, execution ~**1.07 ms**, 27 shared-hit blocks, 1,202 heap fetches. It is one disposable plan, **not p95**, not joined margin processing, not a proof that >1,000 fully reconciled invoices are supported. The existing fail-closed `TOO_LARGE` limit remains.

## Unfinished A00-owned P0/P1 implementation and release gates

1. **Ordinary full REFUND physical cost reversal:** Original `SALE` has a source-backed COGS event; refund `stock_movements.kind='REFUND'` stock is restored but historical COGS sidecar has no certified physical cost compensation. A00 must approve a canonical single-stock-transaction extension and **new forward-only** SQL: original sale `reverses_id` + shop/product/invoice_line/quantity provenance, source valuation snapshot, locks and idempotent event key, cumulative returned ≤ sold, no sale-time revaluation, exact poisha. Until authorized, `UNKNOWN` is correct.
2. **Supplier-return physical asset/WAC:** Verified receipt and supplier credit ≠ exact inventory asset reversal. Review original receipt/lot or pooled WAC allocation, remaining units, concurrency, immutable movement and payout/AP credit as distinct events. No guessed cost. Needs authorized canonical writer, migration, isolated PG18 replay/RLS and finance review.
3. **High-volume complete margin reports:** Bounded paginated/indexed read model and snapshot-backed aggregate/query plan for >1,000 invoices is not implemented. Design an exact source-backed summary or iterative cursor strategy with complete coverage and no false partial totals; measure production-like `EXPLAIN ANALYZE BUFFERS`, concurrency and p95. Until then return `TOO_LARGE`.
4. **Campaign schema/authorization:** M3→M4→M5 remain unnumbered **candidate** migrations; obtain A00 collision-free numbers and replay/checksum/least-privileged writer/RLS/STOP/cancel/send-fence evidence. No valid real Meta/SMS/email operator approval, templates, consent receipts or provider credentials were supplied; **all real channels remain OFF**. Provider acceptance/delivery and cost/conversions remain distinct nullable proof.
5. **G12/G15 deployment:** Provisional 070, login/revocation issuer, unit/MUS dependencies, feature opt-in, signed shared React Android bundling, real Android process-kill/restore/shop-switch tests and human UAT remain open. Unknown checkout commit outcome must never trigger new financial posting; offline is **cart draft only**.
6. **Combined final-source release gate:** A00 independent diff review, effective role/finance RLS, canonical migration namespace, actual Android device, newest main branch drift check, and release approvals remain required. No live migration, backup operation, flag activation, provider credential write or server deploy in this task.

**Boundary:** No Electronics Showroom edits, no changes to historical migration checksum files, no customer/provider live credentials, no production DB data/stock/payments altered. Only the isolated task branch may be pushed; **not main**. Do not present source QA as release certification.
