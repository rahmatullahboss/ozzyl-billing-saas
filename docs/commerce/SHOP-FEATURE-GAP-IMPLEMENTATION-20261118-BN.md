# Ozzyl Billing — Feature Gap Implementation Backlog (Parallel Track)

**Date:** 2026-11-18, **base:** Combined A00 `79e466679c55d535abfff8b0d7ecae5fe774cf93`.  
**Related audit:** `SHOP-FEATURE-GAP-AUDIT-20261118-BN.md`.  
**This branch:** `feature/shop-gap-matrix-report-periods-20261118`.  
**Owner boundary:** Separate worktree, **no edits to G16 warehouse writers, RI physical COGS writers, A00 migrations, G10, current Refund/R10 QA PRs, or other agents' expense UI WIP**.

## Stage 0 — Implemented in this parallel track

**SHOP-REPORT-PERIOD-01 — Dhaka calendar reporting presets (pure, no database)**

- Create deterministic read-only `src/retail/report-period-presets.ts` with `TODAY`, `THIS_WEEK` (Mon–today), `THIS_MONTH` (1st–today), `THIS_YEAR` (Jan 1–today).
- Accept strict `YYYY-MM-DD` Bangladesh business-day anchor, enforce real Gregorian dates, operate UTC date arithmetic to avoid the browser machine's timezone/DST.
- Expose `reportPeriodWindow` and `reportPeriodWindowAtInstant`. Outputs include `from`, `to`, `timeZone:'Asia/Dhaka'`, `basis:'CALENDAR_DAY_TO_DATE'`, `preset` and no financial totals.
- Cover New Year ISO-week rollover, leap dates, year boundaries, invalid dates and a UTC instant that is the next Dhaka day.
- No UI integration into Expense or RI06 yet: other work owns these source areas and backend may impose bounded query windows. **Helper is a tested building block, not a claim that weekly/yearly P&L exists.**

## Stage 1 — Read-only financial clarity (before implementing audited net P&L)

| Ticket | Scope | Owner/coordination | Exit criteria |
|---|---|---|---|
| SHOP-REP-02 | Read-only date preset control in **one owner-approved** dashboard, using existing tenant authorization | Report UI owner; no overlapping Expense/RI WIP | 320/390px Chrome; Bangladesh date cutoff; page reset; old custom ranges still work |
| SHOP-REP-03 | Unified daily/weekly/monthly/yearly **coverage report** | Reporting owner; integrate only existing canonical source | Live-style PG18 1k+ sales; all invoices counted, unknown costs/returns explicitly UNKNOWN, weekly/yearly clearly scoped |
| SHOP-FIN-04 | Audited Net Profit/Loss from verified revenue, return COGS, expense and settlement | **Large RI/Finance implementation**; do not duplicate | Source-event reconciliation, fiscal period boundaries, double-entry balance, no fabricated net; independent exact SHA sign-off |
| SHOP-FIN-05 | Customer + Supplier ledger reconciliation and exports | Due/Procurement owners | per-customer/per-supplier initial + event + final balances; partial payment/return; 403 tenant isolation; safe CSV and PDF |

## Stage 2 — Safety and UX evidence

| Ticket | Scope | Gate |
|---|---|---|
| SHOP-UX-06 | Mobile billing, refund, receipt, scanner, Android regression | no production-claimed PASS without actual hardware and 320/390px E2E |
| SHOP-BKP-07 | Encrypted DB + media backup/restore per shop/install | successful historical restore + RLS + independent owner review + failback rehearsal |
| SHOP-STK-08 | G16 location stock/GRN/sale/returns/warranty writer cutover | **belongs to G16**; not edited in this branch |

## Stage 3 — Large separate product upgrades

| Ticket | Problem | Design before code |
|---|---|---|
| SHOP-I18N-09 | ৬–৭ UI ভাষা, only bn/en now | audit dictionary, product/receipt font and printer glyph coverage, pick requested locales, do not translate persisted merchant data |
| SHOP-FX-10 | Genuine POS multicurrency, not guest invoice currency | choose shop ledger base, per-tender FX snapshots, supplier cost currency, rounding, original-rate refund, reconciliation and reporting |
| SHOP-OFFLINE-11 | Real offline sale, currently only non-financial G15 drafts | write-ahead idempotent offline journal, device key and role revocation, stale stock/price, conflict and replay, payment restrictions, no silent auto-post |
| SHOP-CLOUD-12 | Verified multi-site backup/restore + disaster recovery | retention, encryption, tenant isolation, restore evidence, media checksums |

## Delivery rules

1. **One writer per file area.** PRs #95/#96 (Refund/R10 QA), G16, RI and A00-Migration have exclusive ownership of their existing touched files.
2. No destructive migrations, no activating feature flags, no Cash/Bank/Stock financial posting, no new cloud credentials and no production deployment in this track.
3. P0 blockers must remain **HOLD**, even when this branch's pure tests/build are green.
4. Every follow-up PR must include source SHA, tests PASS/FAIL/SKIP, release gate, rollback and affected shop/tenant surface.
5. `main` merges require independently tested exact SHA. Merge this branch only into an owner-approved **integration candidate** until the release coordinator resolves the broader A00 conflicts.

## Status

- SHOP-REPORT-PERIOD-01: **first parallel implementation** — pure helper plus targeted tests in this branch.
- Other tickets: **backlog**, not built or approved.
