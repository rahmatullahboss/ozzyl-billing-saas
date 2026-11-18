# SHOP-REPORT-PERIOD-01 — Independent QA Evidence

**Date:** 2026-11-18 (Asia/Dhaka)  
**Exact source+test SHA verified:** `9e3f6445a897d4ab275aab749bc4299adca93873`  
**Worktree:** `/data/pos/ozzyl-shop-gap-qa-20261118` (detached, separate from A00/agents).  
**Base:** Combined A00 `79e466679c55d535abfff8b0d7ecae5fe774cf93`.

| Independent command | Actual result |
| --- | --- |
| `node --import tsx --test tests/shop-report-period-presets.test.ts` | **12 PASS / 0 FAIL / 0 SKIP** |
| `npm run typecheck` | **PASS** |
| `npm run build` | **PASS** — Web/Vite + API/esbuild, existing third-party pure annotation and bundle size warnings |

The tests cover strict ISO Gregorian dates, rejected invalid leap/nonexistent dates, Monday-start weekly selection, Sunday bounds, December/January rollover, leap-year monthly/annual starts, invalid preset, invalid Date object, Dhaka UTC +06:00 midnight boundary and timezone-deterministic results.

**No API, Finance, stock or migration writes:** only one isolated pure helper, its tests and Bengali documentation. No UI integration or live report requests. No production flags, database schemas, real customer data, provider credentials or Android artifacts touched.

**Open follow-up:** choose the owner-approved report UI (Expense and RI06 owners still active), apply read-only period presets **within** existing endpoint allowed date bounds, and certify 320/390px Chrome & PostgreSQL report read-only bounds. Weekly/yearly **net P&L remains unimplemented and must not be presented as available.**

This QA documents a first safe implementation slice. It does **not** certify the entire 13-feature audit, the large pending G16/RI/migration projects, cross-site restore or a production release.
