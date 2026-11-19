# A00 — G16 + MUS/Serial + G16-FIN combined source review (2026-11-19)

**Decision: RELEASE HOLD / NO-GO.** This file reports source-only integration in a new isolated server worktree. It does **not** certify activation, numbered migration admission, live financial correctness, Android hardware, or release. Do not merge `main`, deploy, apply production SQL, or enable G16/Serial/payment/stock feature flags.

## Exact source lineage and isolation

- Repository: `rahmatullahboss/ozzyl-billing-saas`.
- Fresh fetched canonical `origin/main`: `309d17871b4cb53abed16f3d2a13f59908afae0d` (at integration review).
- Latest A00 commerce parent: `529a6037` (preserves read-only report-period UI work added after PR #107).
- Draft PR #107: `19dd610c088b83c371a88b2cf31fc9bc68aeb002`.
- Draft PR #104: `27121716db896b088e3be3c9d73e6c1885f9c077`, including the canonical immediate single-location PCS checkout, physical serial unit selection, and narrow SQL executor; no separate stock or money ledger introduced.
- G16 location transfer consistency branch: `b11de952`.
- G16-FIN owner source branch: `a8a7a95f`.
- PR #106 safety fence was already in the A00 parent. Retained. No second physical-pack writer was introduced.
- Integration branch: `integration/a00-g16-mus-serial-fin-hold-20261119`.
- Dedicated server worktree: `/data/pos/ozzyl-a00-g16-mus-serial-fin-hold-20261119`.
- Four clean source worktrees were inspected before integration; no sibling WIP was reset, staged, cleaned, or overwritten.
- Merge sequence: `0a6793d9` (latest parent + #107), `306a0251` (#104), `9c514773` (location), `4734b739` (G16-FIN).
- Only merge conflict: `scripts/g16-pg18-runtime-qa.ts`, an additive test block. Both legacy refusal tests and new successful-checkout tests were preserved; no financial or stock source conflict was silently discarded.
- Additional isolation fix in combined candidate: finance-read availability is explicitly gated on required columns and all five finance guards. Without the unregistered Finance schema the original G16 stock report still returns, with `finance:null` and `financeVisibility:PENDING_FINANCE_SCHEMA`. This is not revenue approval.

## Migration and identity assessment

- Combined source manifest remains **87 registered forward migrations**, highest `101_commerce_shop_capability_authority.sql`.
- MUS `087–094`, Electronics `095–100` and capability `101` are already in current source. Earlier independent Electronics and MUS proposals reused `087–092` for different contents; `scripts/a00-audit-electronics-mus-namespace.mjs` correctly reports six historical source collisions. Do not use the old branch numbering.
- G10 `102_g10_non_cash_exchange_allocation.sql` and `103_g10_physical_cash_split_evidence.sql` remain **candidate-only**, unregistered. Exact source/namespace tests pass; no authorization to apply them.
- `g16_location_runtime_UNNUMBERED.sql`, `g16_active_immediate_sale_UNNUMBERED.sql`, `a00_mus_serial_piece_counts_UNNUMBERED.sql`, and `g16_finance_origin_guard_UNNUMBERED.sql` are **unregistered production candidates**. No number is reserved without all-installation lineage, strict dependencies, schema-owner review and immutable SHA256 approval.
- Prior read-only inspection of **one** running POS DB on 2026-11-17 reported **72/72** applied source SHA256 matches, latest applied `086`, none `087+`. This is **not** an audit of all installations; other pilot, QA, archived and disconnected histories remain unknown.
- No applied migration bytes, original ledger rows, production SQL, environment flags or deployed runtime were changed.

## Fresh local independent combined-source evidence

| Check | Exact outcome | Limits |
|---|---|---|
| `npm ci --no-audit --no-fund --prefer-offline` | PASS | Isolated worktree only |
| `npm run typecheck` | PASS | After source merge, before the finance-readiness guard final commit |
| `npm run build` | PASS | Vite/API build; existing bundle-size advisory |
| G16/stock/MUS/Serial/Finance/native focused Node tests | **86 PASS / 0 FAIL / 0 SKIP** | Test-double and domain contracts, not live hardware |
| G16 PG18 suite initial run | **4 PASS, then FAIL `42703 void_branch_id`** | Found missing Finance schema expectation in integrated owner report |
| Finance-readiness guard + clean G16 re-run | **33 PASS / 0 FAIL / 0 SKIP** | Disposable PG18, 87 original migrations + location/active-sale SQL only; includes authenticated Fastify HTTP 201/200/409, RLS, role revocation, successful concurrent checkout+transfer, overdraw rollback, legacy shop and canonical invoice/payment/stock conservation |
| Independent Finance PG18 | **23 PASS / 0 FAIL / 0 SKIP** | Separate disposable PG18 with 87 migrations + location/Finance candidates; synthetic source rows, not existing checkout/refund/shift HTTP writers |
| G16 synthetic Chromium | **6 PASS / 0 FAIL / 0 SKIP** | Mock HTTP, not authenticated multi-branch browser |
| Serial desktop/mobile Chromium | **4 PASS / 0 FAIL / 0 SKIP** | Dedicated `pos-elec05-serial.config.ts` harness; initial 4 failures were a wrong generic Playwright config serving landing-page fallback, not an app regression |
| Migration collision/namespace safeguards | **10 PASS / 0 FAIL / 0 SKIP** | Source only |
| Combined all-candidate PG18 true checkout | **SKIP / P0 BLOCKED** | Must wire Finance source before original invoice/payment INSERT, all refund and cash-shift writers, and guard approval |
| Authenticated multi-branch Chromium | **SKIP / P0 BLOCKED** | Existing browser tests mock API |
| Android emulator + real device/scanner/BT/USB printer | **SKIP / NOT CERTIFIED** | Native bridge unit coverage is not hardware acceptance |
| All-installation applied SHA256 read-only ledger audit | **SKIP / P0 BLOCKED** | Only one historical running DB known |
| Independent exact-final-SHA Security, Stock and Finance signatures | **SKIP / P0 BLOCKED** | Must re-review after final code and migration contract |
| Full monorepo and populated upgrade/rollback/replay | **SKIP / P0 BLOCKED** | Risk-based subset is not full release certification |

Disposable PostgreSQL containers were task-specific, on loopback `127.0.0.1:55681` and `127.0.0.1:55587`; no production connection was used.

## Specific P0 writer contract incompatibility

**G16-FIN's candidate is not safe to activate with the current original checkout writer.**

- `src/app.ts` inserts `invoices` without `issue_branch_id`; `src/branch/g16-immediate-sale.ts` stamps the issue branch only **after** original invoice/line creation.
- The candidate `g16_finance_origin_guard_UNNUMBERED.sql` rejects an ACTIVE new invoice lacking `issue_branch_id` at **BEFORE INSERT**. Existing checkout therefore cannot pass when both candidates are active.
- The same candidate requires `invoice_payments.collected_branch_id` on **BEFORE INSERT**, whereas current immediate checkout inserts payment then uses `stampG16OriginalPaymentTx`. Reordering or weakening SQL guards without a certified owner transaction contract is forbidden.
- Tracked order reservation, late collections, partial/full returns, refund/void branch events and cash shifts have not all been wired into their original canonical writer transactions. The Finance owner specifically marks these as unimplemented shared-writer integration.
- Sealed Carton/Box/Piece physical serial membership, opening/repack provenance, multi-location exact serial custody and actual Android scanner/print acceptance are still incomplete. Unsafe pack operations remain fail closed.
- Actual installed `087+` histories and cross-installation upgrade dependencies are unverified. Do not infer equality from one 72/72 ledger.

## Next gates and decision

1. Source owners must reconcile original invoice/payment insertion and all tracked return/refund/shift writers in their existing authorized transaction and prove two-way stock/money conservation under concurrency and rollback. No second ledger or alternative writer.
2. Security, Stock and Finance each independently attest **the same final combined SHA** against real PostgreSQL 18, RLS/least privilege, all source/finance event parity, and original ledger writers.
3. Audit every known installed DB (environment ID, applied filenames, original SHA256) strictly read-only. If any site has divergent `087+`, design a forward-only additive branch-specific bridge; never edit applied SQL.
4. Approve and number additive G16/Finance/Serial migration lineage after G10 102/103 status is reconciled. Rehearse fresh + populated upgrades, replay, restore/failback in disposable fixtures.
5. Complete authenticated HTTP+Chromium multi-branch, Android emulator and actual scanner/thermal-printer serial-custody acceptance.
6. Final decision remains **NO-GO / RELEASE HOLD**. All production feature flags OFF; no `main` merge, production DB changes, payment/stock activation or deploy.
