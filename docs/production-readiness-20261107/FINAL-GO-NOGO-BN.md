# Ozzyl Billing SaaS — Agent 00 Lean Go-Live Final Evidence
**Date:** 2026-11-07 (Asia/Dhaka)
**Source under certification:** `chore/lean-golive-rc-20261107` at `b9f82e8` (local only), on `origin/main cd79b2c`. A01 `5c4c3e3`, A02 `0d39ccd`, integrated merge commits `86b4dfa` + `dbfc6c9`, A00 safety `e759cd8`; large-order return cap correction `b9f82e8`.
**Decision:** **NO-GO for full production release and tracked-return rollout.** This does NOT indicate existing F4 application outage.

## What was done
- Read AGENTS, lean Master and Agents 01–05 prompts; avoided ERP/Hono/queue/provider work.
- Inspected Git worktrees; deliberately preserved other agent's dirty main and visual-evidence screenshots. A01 and A02 separate isolated feature branches. At most two coding agents simultaneously. No PR.
- A01 made **narrow** owner-only new tracked return: fully paid 100%, wholly UNDELIVERED tangible goods only. Complete manual recorded refund+credit, release reserved stock once, physical restock **0**, append-only tenant-scoped tables in migration 025, original invoice/payment/stock movement historical data intact, idempotent route. Partial paid, partially delivered, already delivered and service/mixed-return remain rejected; not a complete refund management system.
- A02 new compact Owner-only UI, fail-closed data/capability checks, 320/390px, refund retry reuse same payload/idempotency key after unknown outcome; ordinary checkout unchanged.
- A00 shared contracts now include REFUNDED status and optional return/reconciliation report DTOs. Fixed a source-level ordinary void authorization race by rechecking active owner/shop/subscription *inside transaction after invoice lock*; added disposable native PostgreSQL concurrency regression.
- These changes are merged **only into isolated local candidate**, **not** GitHub main, production or active merchant DB.

## Exact RC independent QA actually run
| Check | Result |
| --- | --- |
| Typecheck + Vite/API build | PASS; nonblocking Vite 639.91 kB chunk warning |
| Disposable PostgreSQL integration, migration twice, idempotency/RLS/Refund/Stock/Finance | **130 PASS / 0 FAIL / 4 opt-in SKIP** (134 tests) |
| Fresh synthetic isolated snapshot restore | 28 tables, 22 FORCE-RLS verified; **NOT** a real production-copy encrypted R2 restore |
| Tracked flow Chrome / isolated PostgreSQL | **5 / 5 PASS** |
| Retail customer/catalog/ordinary-refund/stock UI Chrome | **5 / 5 PASS** |
| New A02 refund/return UI Chrome | **10 / 10 PASS**, 320/390px, unknown commit, cashier denial, partially delivered blocked |
| Specialty R02 media, R06 audit, R09 QA-only tax | **8 / 8 PASS**, in dedicated synthetic environments |
| Backup/watchdog/ops | **18 / 18 PASS** |
| Dependency audit (production high threshold) | **0 high vulnerabilities** |
| Dedicated negative return guards/schema | **20 / 20 PASS** included in integrated suite |
| Real merchant production transactions changed | **0**, none attempted |

The 4 default SKIP tests are environment-gated, **NOT a PASS count**. After Agent04 found a P2 cap mismatch, A00 made a safe-integer return/schema/UI correction and added a real HTTP/PostgreSQL 2e12-poisha synthetic return regression. Retest on the resulting source: **130 PASS / 0 FAIL / 4 SKIP** native PostgreSQL suite and **12 / 12 PASS** dedicated frontend refund API/availability unit assertions. Other opt-in Chrome/media/audit suites were exercised separately; exact exhaustive release candidate coverage still needs independent Agent04 signoff. Full stock/finance suite includes new return guards and active owner revocation race.

## Live (read only) and offsite context
- Other release agent previously deployed scoped F4 `f174891` (image digest `sha256:6561979c241f9769e4203aa3f1ed648ce0a03037fb835e0a4663c6ab1e33cc1c`) with encrypted R2 pre/post backup/isolated restore, documented in release67. Running app and PG last observed healthy, local `/api/ready` HTTP 200, unauthenticated order HTTP 401.
- A server curl request received Cloudflare 403 challenge; another agent's release67 documents public HTTPS HTTP 200. Human signed-in public browser remains unverified in THIS candidate.
- Backup job configured 03:25 UTC; watchdog every two hours; configuration existence is not proof of successful next schedule.
- Media baseline had **zero actual live media objects**; nonempty real media restore and PITR/RTO not certified.
- **No new encrypted production R2 DB+media pre-deployment backup/independent restore was created for candidate e759cd8.** Previous F4 archives do not authorize current candidate.

## Open release gates
| Gate | Verdict | Blocker |
| --- | --- | --- |
| G01 essential partial-paid, partially delivered and physically returned items refund/return | **P0 OPEN** | RC explicitly rejects them (safe fail-closed). No credit-only or deferred refund |
| G02 all date/status/refund/credit/stock report reconciliation for new 025 | **PARTIAL** | Isolated tests and corrected historical collections, but independent full event matrix/receipts and prod-copy finance invariant acceptance missing |
| G03 independent authenticated 2-tenant/2-role browser & adversarial concurrency | **PARTIAL** | Native PG + browser suites pass, but no actual backend-integrated tracked-return browser journey or live authenticated test-shop approval. See A04 review |
| G04 isolated, explicitly owner-approved live synthetic test shop UAT | **BLOCKED** | No operator sign-in, approval or real live test shop authorization evidence in session |
| G05 POS58/POS80 USB/Bluetooth/cutter and physical barcode scanner | **BLOCKED** | No device/operator/sample printed receipt evidence; mock/preview cannot stand in |
| G06 new encrypted production R2 DB+media archive plus independent restored production copy | **BLOCKED** | Must re-download, verify hash, restore 025, test 22 FORCE-RLS, app-role/RLS and unchanged financial fingerprints before rollout |
| G07 F3/F5/F6 finance/unknown-commit/lock bounds | **PARTIAL** | Unit/integration tests pass; full alternate writer/adversarial/real latency not certified |
| G08 human shop/network measured p95 and mobile UAT | **PARTIAL** | 320/390px Chrome synthetic PASS, real operator/samples absent |
| G09 non-force main merge/push/app-only deploy/postdeploy verify | **NOT STARTED** | Conditional on G01–G08 and current-source encrypted backup/restore; production is unchanged by A00 |

## Safe handover
- Clean candidate root `/data/pos/ozzyl-billing-golive-rc-20261107`, branch `chore/lean-golive-rc-20261107`.
- A01 source `/data/pos/ozzyl-billing-golive-a01-20261107`; A02 `...-a02-20261107`.
- A04 independent read-only audit: `docs/production-readiness-20261107/qa/A04-INDEPENDENT-RC-REVIEW-BN.md`. Reviewed older source and found a 2e12-poisha limitation now corrected; no post-fix independent re-review.
- A05 approved synthetic-shop/hardware step-by-step runbook: `docs/production-readiness-20261107/qa/A05-LIVE-UAT-HARDWARE-CHECKLIST-BN.md`.
- Do not reuse previous F4 backup as deployment gate. Keep existing production app intact and preserve rollback image; never clean/overwrite other projects or active worktrees.
- Once independent checks and signed UAT/hardware are complete: fetch latest origin/main, reconcile drift; restore fresh encrypted production archive independently, test 025 migration on copy twice, check 22 FORCE-RLS and accounting fingerprints, then merge non-force, push and controlled app-only deploy with post-deploy read-only verification. **Do not claim GO until all actual evidence PASS.**

**Real release status: NO-GO, candidate local and fully reversible; no user funds or stock changed.**
