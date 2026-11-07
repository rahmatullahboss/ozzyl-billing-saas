# Agent 00 — Integration batch 1: স্বাধীন QA ও release gates

**তারিখ:** 2026-11-07 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Original frozen RC:** `816afcd5124b7e63dfc08993df8a8a21c49ffd5d`  
**Tested integrated code SHA:** `8eb6bfa6c8bdf98ff8b4cbb9dbe1ee2039b8f956`  
**GitHub/local origin/main at recheck:** `cd79b2c2e7ea36bcb5c1f8174f6fe7815c151de0`  
**Integration worktree:** `/data/pos/ozzyl-billing-golive-a00-int-20261107`  
**Branch:** `integration/lean-golive-a00-20261107-v2`  
**Production:** UNCHANGED; **main:** NOT MERGED; **push:** NOT DONE; **deploy:** NOT DONE.

## Reviewed and locally integrated committed handoffs

| Owner | Agent original commit | Integration commit | Scope |
| --- | --- | --- | --- |
| A01 | `334c1cadfbac9a898ebdf3043fa495f6c65475ef` | `7966e5f` | Whole-order FULL_RETURN for part-paid/part-delivered orders, inspected restock, migration 026, tests |
| A02 | `1191b4ce96669c4418823ec23c332d147f583ce7` | `4e60e19` | Ordinary refund response/unknown outcome validation + Chrome tests |
| A06 | `554306b` | `0c3f12f` | Refund-date and collection-date owner events CSV, immutable customer history, receipt snapshot |
| A07 | `22927769071868d26dfa74e55ba4ac13bee33212` | `8eb6bfa` | Six additional native PostgreSQL/Fastify security assertions |

Cherry-picks completed without conflicts on a **separate clean worktree**. Existing RC, original `main` and agents' worktrees (including A02's currently uncommitted FULL_RETURN UI changes) were not reset, overwritten, deleted or merged.

## A00 actually executed, at tested SHA 8eb6bfa

| Command | Result |
| --- | --- |
| `npm ci --prefer-offline --no-audit --no-fund` | PASS, 258 packages |
| `npm run typecheck` | PASS, 0 TS errors |
| `npm run build` | PASS, existing 500-kB client chunk warning |
| `npm run test:unit` | 4 PASS, 0 FAIL |
| `npm run test:ops` | 18 PASS, 0 FAIL |
| `npm audit --omit=dev --audit-level=high` | 0 vulnerabilities |
| `npx tsx scripts/verify-a01-refund-qa.ts` | 21 PASS, 0 FAIL/SKIP; first 22 migrations applied, replay 22 skipped |
| `A01_FULL_SUITE=1 npx tsx scripts/verify-a01-refund-qa.ts` | **139 PASS / 0 FAIL / 4 SKIP**, separate fresh local PostgreSQL; 22 migrations, restore: 28 tables / 22 FORCE RLS |
| `npx playwright test --config=browser-tests/refund-playwright.config.ts` | 11 Chrome fixture tests PASS |
| `npm run qa:retail:specialized` | 8 PASS (R02 4, R06 3, R09 1) |
| `OZZYL_RETAIL_BROWSER_QA=ux npx tsx scripts/verify-retail-qa.ts` | 5/5 native local Chrome + real local Fastify/PostgreSQL PASS; 1/1 R01 PG PASS, migration replay/restore PASS |
| `OZZYL_RETAIL_BROWSER_QA=tracked npx tsx scripts/verify-retail-qa.ts` | **139 PASS / 0 FAIL / 4 SKIP** backend; 6/6 integrated native Chrome PASS for tracked checkout, partial delivery, installment, role/tenant, mobile. No FULL_RETURN UI journey in this six-test batch. |

Four full-suite opt-in SKIPs were not treated as PASS; separate specialized R02/R06/R09 execution covers much, but the dedicated full tracked-return browser certification is still missing. The successful five UX tests cover general owner/customer/delivery/ordinary refund, **not yet FULL_RETURN from creation to terminal return in native Chrome**. All PostgreSQL QA uses disposable loopback databases; no real merchant transactions were intentionally modified.

## G01–G09 at batch 1

| Gate | State | Next requirement |
| --- | --- | --- |
| G01 Tracked return | **LOCAL BACKEND PASS / UI OPEN** | A02 must finish & commit FULL_RETURN UI; test part-paid/part-delivered and inspected restock end-to-end; item-wise partial return that keeps invoice open still unsupported and intentionally disabled |
| G02 Money/stock and reporting | **LOCAL PASS / independent acceptance PENDING** | A03 final SHA financial review, refund-event CSV vs customer statements vs receipt consistency, bounded concurrency |
| G03 2-tenant E2E/security | **PARTIAL PASS** | A04 native Chrome tracked-return journey and final-SHA complete E2E; A07 026/post-integration independent security signoff |
| G04 Authenticated production UAT | **BLOCKED** | Approved isolated test shop + Owner/Cashier accounts + real operator evidence, no merchant financial mutation |
| G05 Physical POS hardware | **BLOCKED** | Actual POS58/80 Bangla/cutter/USB/Bluetooth, barcode scanner, A4/A5 output |
| G06 Recovery | **PARTIAL PASS** | Separate A05 reported 2026-11-07 02:49UTC encrypted R2 DB/media archive checksum and isolated restore PASS, but **pre-026**, only 20 live-source RLS tables; fresh post-026 22-table restore preflight, scheduled cron observation, nonempty-media evidence where applicable, rollback exercise needed |
| G07 Financial adversarial | **PARTIAL** | A03 independent final-SHA report while concurrent posting/refund, DB deadlock/unknown commit recovery, cash/credit separation |
| G08 Mobile/performance | **PARTIAL** | 320/390 Chrome fixtures PASS, real operator UX / latency p95 unverified |
| G09 Release | **NO-GO** | A02 final UI + A04/A03/A07 final acceptance + A05 operational gates, fresh backup before any production migration; no merge/push/deploy yet |

**Current decision: NO-GO for full new refund/return production rollout.** This is a genuine local integration/test result, not production signoff. Complete or explicitly de-scope the item-wise return contract in the lean release, without silently claiming unsupported behavior; current full-order terminal return still needs UI acceptance.

**Release boundary:** Do not merge to `main`, push or deploy until mandatory G01–G09 evidence is present, authenticated production UAT/hardware limitations are resolved or formally handled by owner, and a newly frozen integrated SHA is certified. The existing live F4 app is independent of this batch.
