# Agent 00 — Agent 02 P0 synchronous submit integration and final independent QA handoff

**Date:** 2026-11-07 (Asia/Dhaka)  
**Previous frozen RC:** `8540d44fae11a5fcd8dcaa62a782b6aa8d2176c8`  
**Integrated fix:** Agent02 `6b41a388f4736815121d49d39c870eab11537370`  
**Code SHA actually retested by Agent00:** `ba9263b9cad24ca63ca9a2beedf5206a620649c5`  
**Integration worktree:** `/data/pos/ozzyl-billing-golive-a00-int-20261107`  
**Branch:** `integration/lean-golive-a00-20261107-v2`

## Release decision

**LOCAL INTEGRATION PASS; full production release stays NO-GO.** This commit fixes only the P0 frontend synchronous duplicate-click race in `web/retail/PartialReturnDialog.tsx`; A01 financial/stock posting, migration 025–027, A00 verified read-only preview, A06 reports and the security/RLS backend remain unchanged. Neither live production nor GitHub main was mutated or deployed by Agent00.

Agent04 previously reproduced a true native Chrome duplicate-submit + lost-ack P0 at the older SHA: two POSTs, two keys, one ledger event, blocked UI. Agent02 independently reran the original Agent04 adversarial test unchanged on its own committed `6b41a388...`: real native Chrome/PG **3 PASS / 0 FAIL**, including one initial POST, one key, one ledger event, 200 same-key retry, UI success. This independent Agent02 evidence is recorded in `qa/A02-P0-SYNC-SUBMIT-RACE-FIX-HANDOFF-BN.md`. **Agent04 final independent rerun on the new integrated SHA is still mandatory.**

## Agent00 performed integration and QA

- Verified isolated Agent02 worktree was clean and exact commit directly descends from old frozen `8540d44`.
- Reviewed synchronous guard: `inFlight.current=true` set before any awaited fresh invoice GET; first action freezes `{body,key}`; uncertain outcomes retain exact attempt; safe same-key retry skips stale GET; 4xx known rejection blocks further posting. No backend or ledger changes.
- Cherry-picked commit on dedicated A00 branch with **no conflict**; earlier Agent03/Agent04 **uncommitted** tests, reports, screenshots and evidence in A00 worktree were preserved.
- `npm run typecheck`: **PASS, 0 TS errors**
- `npm run build`: **PASS**, previous >500kB main chunk warning; partial dialog ~16.02 kB lazy chunk.
- `node --import tsx --test browser-tests/refund-api.unit.ts`: **13/13 PASS**.
- `npx playwright test --config=browser-tests/refund-playwright.config.ts`: **22/22 PASS**; new test asserts double-click before intentionally delayed preflight never sends two initial return POSTs.
- `A01_FULL_SUITE=1 npx tsx scripts/verify-a01-refund-qa.ts`: **149 PASS / 0 FAIL / 4 SKIP**; 153 tests incl. separate uncommitted Agent03 QA test; genuine disposable native PostgreSQL, migrations apply/replay; 4 opt-in SKIPs are NOT PASS. A03 test remains uncommitted in A00 worktree, not part of the committed SHA.
- `BILLING_BACKUP_DIR=../ozzyl-billing-live-20261106/backups/production node --env-file=../ozzyl-billing-live-20261106/.env.production scripts/a05-verify-production-copy-025027.mjs ../ozzyl-billing-live-20261106/backups/production/ozzyl-billing-2026-11-07T03-25-01.323Z-5f777b09.pgc.gcm`: **PASS at `ba9263b9...`**. Scheduled encrypted R2 archive checksum `61680113f137f9c0c8b509f7029d46584f06c2ff0cefc0edd71682401b663259`, restored in disposable local PG; migration 3 applied then 0 on repeat; 30 critical inventory tables, 24 FORCE RLS, 33 unchanged row fingerprints, 17 retained finance baselines, 7 clean integrity checks, 11 historic invoices. `productionDatabaseMutated=false`, `mediaObjectBytesCertified=false`.

## Handoff to final independent agents

**Agent04 first:** Work from a fresh isolated worktree at the FINAL A00 integration HEAD, pin that SHA in the QA runner and run Agent04's original unchanged `browser-tests/agent04-final-real-partial.spec.ts` test plus checkout/refund and same-turn duplicate/lost-ACK. Insist **one original POST, one key, one credit event, zero phantom cash, 200 exact same-key replay, correct UI**, 320/390px, multiple real partial returns, FULL_RETURN. Avoid using the old report at `8540d44` as a current verdict. Save screenshots/trace/QA PASS/FAIL/SKIP.

**Agent03/07:** Do bounded scope-diff review and affected finance/security regression on this newly frozen SHA; no need to repeat historical work unnecessarily. If any original finance or RLS source changes appear, re-run full independent acceptance.

**Agent05 remaining blockers:** Approved authentic isolated production UAT shop and Owner/Cashier, actual POS58/POS80 Bengali print/cutter/USB/Bluetooth scanner/A4/A5 on real devices, nonempty-media recovery, notification delivery, rollback/forward-recovery behavior after 027 posted events, disk capacity. Previous snapshot restore is not sufficient for full merchant go-live.

**Do not push/merge main or deploy on current evidence alone.** The untracked Agent03/04 QA files are not financial runtime changes and must be preserved for their owners.
