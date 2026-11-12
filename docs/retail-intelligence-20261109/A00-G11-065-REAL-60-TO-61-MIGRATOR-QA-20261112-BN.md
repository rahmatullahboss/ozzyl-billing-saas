# A00 G11 — Real 60→61 Forward-only Migration Runner QA (2026-11-12)

**Result:** PASS for the actual `src/migrate.ts` engine in a disposable PostgreSQL 18 Docker container. This is **not** production migration approval. Current `main` still has only **60** registered migrations; candidate `sql/065_g11_coupon_financial_ledger.sql` must remain unregistered until controlled release.

## What was actually tested

- Entry: `CI= G11_COUPON065_FORWARD_MIGRATOR_QA=YES G11_COUPON065_EXPECTED_SHA=<current QA HEAD> node scripts/g11-coupon065-real-forward-migrator-pg18.mjs`.
- The script verifies its **exact Git SHA**, source migration count=60 and pinned `065` digest `6eb09bfc6e04c4f671093dc115ab3ba78341c6f59f471288eb51d6b1a65048e6`. It rejects production mode, remote CI and any pre-registered `065` source.
- An isolated temporary source sandbox copies the actual `src/migrate.ts`, `src/config.ts` and a locally constructed 61-file manifest; it symlinks the original 60 immutable SQL files for reading and **copies** only candidate 065 for failure injection. The real working-tree `src/migration-manifest.ts` is **never modified**, never committed as 61, and never selected for production.
- A random loopback-only disposable PostgreSQL 18 container is started with fresh **synthetic** credentials. Its first stage runs the actual source 60 migration engine to build the authentic baseline.
- Failed 065 SQL injection is appended **after** candidate DDL and run through the actual migrator. The entire transaction rolls back: no offer table, no `ozzyl_coupon_writer` role and migration ledger still **60**.
- Two competing real migration processes are launched against the **same disposable** PG18 at 60. Their advisory lock serializes the one-way upgrade: one reports `applied=1`, the other `applied=0`; both finish with **61** recorded migrations, correct immutable SHA.
- An ordinary third replay reports `applied=0, skipped=61`. Exact 60 historical and candidate 065 hashes remain consistent.
- Candidate SQL tampered after installation triggers **MIGRATION_CHECKSUM_MISMATCH**; conflicting `065_competing_agent_settlement.sql` triggers **MIGRATION_NAMESPACE_CONFLICT**. A deliberately corrupted historical checksum likewise blocks migration. Every test restores its **disposable** expected values before completion.
- After 61, confirms **3 FORCE RLS** coupon tables, **2 active deferred financial guards**, dedicated writer group **NOLOGIN**, exact registered hash and unchanged independent SQL runner.
- Docker container and temporary source sandbox are removed. No real customer record or production role is touched, and no background runner, GitHub CI, R2 mutation, live restart or feature flag is used.

**Initial tested task SHA:** `5b6441a6a608d311e80d2e342a4257d27521127b` → `G11_065_REAL_FORWARD_MIGRATOR_PG18_PASS`. A new combined-SHA run is required if new contributions arrive before merge.

## Why the production release stays HOLD

This proves the migration **mechanism**, not that a live 61st migration can safely be activated now. A true production release additionally requires:

1. A frozen exact SHA and immutable Docker image; no competing agent may claim migration 065 or edit historical SQL.
2. Fresh exact-source encrypted R2 DB+private-media **byte-level paired** recovery certificate; not merely a historical backup marker.
3. Signed controlled maintenance/rollback window and independent merchant UAT, especially real scanner/thermal POS58/POS80, return/void/reprint/discount with two shops and Android compatibility.
4. Valid dedicated non-SET/non-ADMIN coupon writer LOGIN secret provisioned through an approved protected path, and exact 61-ledger read-only audit of *real* installed schema, triggers and RLS.
5. Safe stage order: register/apply 065 only when approved; enable `G11_COUPON_LEDGER_PRESENT=true` on **every app instance** after schema creation, while Posting/Management remain OFF until final financial/merchant approval.
6. After any real coupon is redeemed, never turn ledger-present OFF or remove immutable coupon evidence. To suspend sales, disable new posting and management only, leaving reversal/refund coverage intact.

**Verdict:** G11 Coupon 065 **real migrator path PASS locally**; release authorization/merchant hardware and production credential **HOLD**. Routine POS checkout remains independent of the optional Coupon path.
