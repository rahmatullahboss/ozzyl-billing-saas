# POS Quality Wave 1 — Multi-Agent handoff (Bengali)

Repo: `rahmatullahboss/ozzyl-billing-saas`
Working branch: `task/pos-quality-p0-wave1-20261108` (base `77afa406c`).
Before any work verify current main and other agents' branches. **Dealer program is actively owned elsewhere. Avoid all dealer/brand/landing/auth/commission/finance/migration files.** Maximum two coding agents simultaneously; integration Agent 00 only. No main push or production deploy without full QA and owner workflow. Follow AGENTS.md, README, 50 guardrails, docs/02, docs/03, docs/pos-quality-20261108/00-MASTER-PLAN-BN.md.

## Agent 00 — POS Quality Integrator & Reviewer
Review wave 1 code against current main; confirm no dealer conflicts, check branch drift, run TypeScript/build, focused unit & real browser synthetic tests, check unknown-outcome idempotency & duplicate-scan. If red, hand scoped corrections to owner agent; do not merge until green. Verify security, real R2 backup+restored-copy gate and hardware/merchant certification before any production release. Output base SHA, source SHA, commands, PASS/FAIL/SKIP, current main merge/push/deploy status separately.

## Agent 01 — POS Cart / Barcode Safety
Own `web/retail/pos-stock-guard.ts`, targeted `web/main.tsx` integration and focused tests only (coordinate shared file ownership with 00). Count **aggregate selected quantities across all rows for a product** before scanner increment or quick add. Reject tracked product if next count exceeds on-hand; do not trust UI as final stock source. Include duplicate rows, zero/negative stock, untracked product, rapid scan, and product switch. No backend/merchant stock schema change. Report SHA and tests, no main.

## Agent 02 — Confirmed Bill Receipt Recovery
Own only `web/main.tsx` agreed section and focused tests after 01/shared-file coordination. On verified POST success store committed bill ID and clear in-flight POST before subsequent receipt fetch. On receipt GET error show unambiguous **বিল সেভ হয়েছে** and **রসিদ আবার খুলুন**; never call create bill again on receipt recovery. On failed/unknown POST maintain same idempotency key and payload, don't claim success. Restore print preview on retry. No backend or billing event mutation. Report SHA and tests, no main.

## Agent 03 — Independent Browser QA
No implementation writes. Confirm current source committed SHA, run disposable Fastify+PostgreSQL browser for 1) 3rd scan stock=2 blocked 2) POST committed/GET 503 recovery 3) POST unknown/lost ACK reuses same POST idempotency 4) owner/cashier, mobile+desktop 5) receipt/due/refund/regression 6) no dealer files changed. If integration environment unavailable, SKIP with reason and NO-GO, not PASS. Report review/hard blockers to 00.

## Agent 04 — Real Shop Hardware & Speed Pilot (later only)
Use authorized test shop(s), consent and physical devices. No production synthetic sale without explicit owner/shop authorization. Measure POS58/POS80 Bengali glyph, print sizes, cutter, scanner, BLE/USB, p50/p95 scan→bill committed, committed→receipt, opening Billing, customer search, return, mobile viewport. Identify exact reproduced failures and hardware IDs (no secrets), write findings; do not change finance/DB automatically. Nonempty media restore/PITR separately audited.

## Sequencing
00 first freezes contracts; 01 & 02 sequential on shared `web/main.tsx` to avoid conflict, 03 independently after implementation; 04 scheduled as real-world pilot. Parallelize only where files do not overlap. Old /detached worktrees not authoritative without source SHA.

Deliverables: links/commits, tests, review findings, NO false deployment claims.
