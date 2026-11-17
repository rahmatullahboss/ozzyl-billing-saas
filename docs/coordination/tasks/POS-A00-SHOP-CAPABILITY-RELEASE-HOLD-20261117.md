# A00 — Per-Shop Commerce Capability Authority & QA (17 Nov 2026)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Candidate branch:** `task/a00-commerce-shop-capability-20261117`
**Parent combined source:** `integration/a00-commerce-combined-source-20261117@6d47e3a7`
**Production verdict:** **HOLD / NO-GO. No `main` merge, live SQL, financial payout, SMS provider or deployment.**

## What has been implemented

- Source-only forward migration `101_commerce_shop_capability_authority.sql`, **after**
  the candidate MUS 087–094 and Electronics 095–100 lineage. Immutable earlier
  migration files are unchanged.
- Three new tables `commerce_shop_capabilities`, `commerce_capability_events`
  and `commerce_capability_commands` with per-shop FORCE RLS and strictly
  scoped ACL. Immutable event/command history, per-shop monotonic version,
  update serialization, owner membership and subscription recheck, and exact
  idempotent replay (including lost HTTP acknowledgment).
- Dedicated `ozzyl_commerce_capability_writer` NOLOGIN role. A completely
  separate configured restricted LOGIN is required for mutation.
  `ozzyl_app`, schema/migration owner, cash-refund executor, public and cashier
  are **not** authorized to call this writer. `src/db.ts` retains the earlier
  cash-refund executor's **USAGE** privilege gate.
- Authenticated owner API:
  `GET /api/shops/:shopId/commerce/capabilities`,
  `GET .../history`,
  `PUT .../:capability` with `Idempotency-Key`,
  `expectedVersion`, reason and exact shop actor.
- Simple responsive Bengali/English owner Settings panel with current
  optional modules, status, audit history, reason, and same-key retry of a
  potentially lost acknowledgment; does not expose any provider credentials.
- Enforced at the existing **same canonical transaction** for new EMI plan
  issuance, new Serial/IMEI profile enablement, new serial purchase stock intake,
  new serialized sale allocation and new digital invoice share issuance.
  Deployment flag **and** persisted shop opt-in are required. A scoped,
  read-only SECURITY DEFINER row-lock lookup does **not** grant UPDATE to
  ordinary `ozzyl_app`. Generic app still cannot mutate preferences.
- Existing installment collection, previous customer share read/revoke,
  outstanding warranty and original serial return/claims are intentionally
  **not cut off when a new-module opt-in is revoked**.
- Transactional SMS new delivery remains OFF regardless of owner preference
  until independent provider/sender/consent certification. The new optional
  WARRANTY preference is also blocked from being marked available/activated
  until its new-policy runtime adapter is approved; **legacy warranty claims
  remain available**.

## Executed exact-code QA evidence

- `npm run typecheck` and Web/API `npm run build` — PASS on this source;
  non-blocking bundle-size warnings only.
- Real isolated PostgreSQL 18 with random credentials and automatic
  Docker cleanup: **87/87 migrations** fresh apply, checksum replay,
  two-shop RLS, restrict-role controls, plus real Fastify EMI/payment,
  expired/revoked public invoice and opt-out/revocation collection tests — PASS.
- Isolated PG18 capability HTTP+DB test — PASS, no SKIPs: owner-only,
  cashier/foreign-shop denial, standard app cannot write, restricted login
  denies superuser/app credential fallback, event immutability, version CAS,
  replay/mismatched replay denial, revoked membership, and blocked live SMS
  and uncertified optional warranty.
- Real PG18 Serial/IMEI GRN/sale/handover/return — PASS including **new
  profile denied while opted-out**, new profile allowed after opt-in. The
  `/warranty/serial-capability` read endpoint now reports true/false from
  the shop's actual persisted opt-in (not the global feature flag alone);
  active → disabled → re-enabled status verified on the same synthetic shop.
- Real PG18 + Chromium EMI/invoice — **11/11 PASS** with shop-scoped 1,002
  plan report, mobile 390 px, public link and cross-shop denial.
- Earlier complete six-shard native baseline on this task branch (before
  its final tiny SQL/Warranty/profile fail-closed hardening): **1,300 PASS,
  0 FAIL, 30 SKIP**. Shard 5 and 6 each ran as two non-overlapping
  deterministic test-file partitions because 110-second one-shot limit;
  all shards/partitions independently passed disposable DB backup/restore
  fingerprint and forced cleanup. Shards 1–4 + 5A/5B + 6A/6B =
  `251+205+194+217+144+108+85+96=1300`.
- Subsequent impacted-surface regression: capability PG18 PASS, combined
  migration/EMI smoke PASS after blocked Warranty activation and existing
  installment collection post-opt-out, serial PG18 PASS after profile opt-out
  guard, 24/0/1 focused DB/finance/refund PASS/FAIL/SKIP, and 10/10
  digital-invoice contract PASS.
- Additional **real two-connection PostgreSQL 18 concurrency and revocation**
  tests PASS: simultaneous same-key owner PUTs produce exactly one committed
  version/audit/command plus one replay; two distinct keys with the same
  expected version produce 200 and 409 (no lost update); and a restricted
  writer waiting on an uncommitted owner-membership revocation is rejected
  with SQLSTATE 42501 *after* that revocation commits. No event is written
  on the denied race. Owner lock/wait evidence was verified against
  `pg_stat_activity`, not inferred from sequential calls.
- Independent A00 running PostgreSQL read-only evidence reports **72/72**
  existing 001–086 SQL filename/SHA256 records matched and **no 087+**
  in the **single inspected running DB**. See independent agent's
  `POS-A00-RUNNING-MIGRATION-LEDGER-SHA256-READONLY-20261117.md`.
  **Other installed ledgers remain unverified.**
  **Full six-shard final SHA rerun remains an independent release gate**,
  not claimed here.

## Pending release requirements — do NOT bypass

1. Cross-installation **read-only applied-ledger/checksum audit** verifying
   whether any existing QA, pilot or production installation recorded 087+.
   Candidate 087–101 allocation may not be applied if even one relevant
   installed ledger conflicts. Main at review `2125f37e` has progressed
   independently; A00 must reconcile new main and all parallel branch queues.
2. Independent restricted LOGIN account provisioning, privileges and
   secret handling in the actual deployment environment; this PR does
   not issue production credentials.
3. Final exact-SHA six-shard and combined finance/stock negative QA,
   30 documented specialist skips, Android/physical barcode and thermal
   print, backup/restore rehearsal and independent RLS security signoff.
4. Full physical piece-accounted BOX/CARTON/Serial integration remains
   fail-closed. G10 physical downgrade payout/serial exchange and optional
   Warranty *new-policy* adapter are not certified.
5. Real SMS gateway/sender/callback/consent activation is separately
   gated; no real SMS sent during this candidate QA.

**Disposition:** Reviewable candidate code, tested local source. No production
activation, deployment, `main` merge or source of cash/stock authority changed.
