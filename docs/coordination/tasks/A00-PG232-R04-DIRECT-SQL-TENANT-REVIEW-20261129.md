# A00 — Exact-Main local R04 + direct PostgreSQL writer-denial delta

**Date:** 2026-11-29. **Repository:** `rahmatullahboss/ozzyl-billing-saas`. **Base Main/source SHA:** `5feece98a69a93e8829fbfc742a61178ce32bca6`.

## Scope and acceptance boundaries

This follow-up changes **only local QA scripts**. Original Fastify/React/Android runtime, financial writers, original 87 registered SQL, pinned forward 145, migration manifest, release gates, provider configuration and Production database/image are unchanged. This is A00-authored executable evidence, **not** independent A2 seven-alternative semantic certification or A6 whole-V1 GO.

### R04 original Analytics

The unchanged `tests/retail-analytics.test.ts` was actually executed on a disposable localhost PostgreSQL 18 fixture with dedicated `ozzyl_owner` and NOBYPASSRLS `ozzyl_app` identities and exact port `127.0.0.1:55492`: **1/1 PASS**. Authenticated shop owner/cashier, anonymous/cross-shop denials, historical original invoice price, Bangladesh date windows, known/unknown current valuation and SQL RLS were exercised. Test-owned randomized database and temporary Docker service were removed.

Added `scripts/a00-r04-analytics-local-pg18-qa.mjs` as an opt-in repeatable execution envelope: `NODE_ENV=test A00_R04_LOCAL_PG18=YES node scripts/a00-r04-analytics-local-pg18-qa.mjs`. It checks the fixed localhost port is free, creates only an individually labeled temporary PostgreSQL 18 Docker container and restricted login, executes the **unchanged original R04 test**, and removes only its matching labeled container. No access to Production, no CI runner. A first run hit PostgreSQL's transient bootstrap-ready/init-restart race and safely removed its container; the wrapper was corrected to await the final startup. Its subsequent runs reported `EADDRINUSE 127.0.0.1:55492` **before** any container launch despite `ss` showing no host listener. Hence **the wrapper itself is not yet a qualified repeat PASS**; preserve the actual initial original 1/1 PASS, and rerun the wrapper only after legitimate port availability. Do not weaken the fixed-port original test guard or redirect it to an existing DB.

### SQL-level restricted role and tenant denial

Extended `scripts/a2-independent-sql-232-pg18-qa.mjs` only in the existing disposable 232-schema PostgreSQL 18 harness, with actual source roles. All synthetic user/shop setup and rejected SQL are within rolled-back temporary transactions. The negative checks:

1. Create two tenant identities in disposable PG, set `app.shop_id` to A, `SET LOCAL ROLE ozzyl_app`, attempt direct INSERT against B's `invoice_order_partial_returns` and `electronics_serial_events`; both raise SQLSTATE `42501`, preserving deterministic table row count/hash.
2. Connect as a **real PostgreSQL LOGIN** where `session_user=current_user='ozzyl_app'`, attempt `SET LOCAL ROLE ozzyl_g16_bill_poster` (SQLSTATE `42501`), and attempt both direct foreign-tenant SQL INSERTs (SQLSTATE `42501`); all SAVEPOINTs rolled back.

Original complete suite command:
```sh
NODE_ENV=test AGENT6_V1_DISPOSABLE_PG18=YES node scripts/a2-independent-sql-232-pg18-qa.mjs
```

Exit **0**; new markers `A00_232_FOREIGN_SHOP_DIRECT_SQL_HEADER_AND_SERIAL_DENIED_PASS` and `A00_232_ACTUAL_APP_SESSION_SQL_FOREIGN_TENANT_AND_TRUSTED_ROLE_DENIED_PASS`. Existing effective catalog 7, 15 forced-RLS, synthetic historical anomaly detectors, 87→231→forced failure rollback→232→replay 232, historical hashes and checksum-tamper rejection all still PASS. Disposable database/container cleanup PASS.

This establishes direct SQL writer denials independently of HTTP 403 and tests both role assumption and actual login identity. It **does not** prove full valid-but-forged approved-writer same-session/same-XID Serial/custody/Finance graph, historical authentic imported customer stock, or unknown PostgreSQL server COMMIT outcome.

### Independent scoped read-only review

A separate read-only OpenCode `plan` reviewer (model `opencode/deepseek-v4.1-flash-free`) examined exact clean detached A2 source `5feece98...`, particularly `scripts/agent-a-sealed-sales-pg18-qa.ts:1375-1490` and effective SQL deferred guards. Reviewer found the putative complete forged-principal fixture is **wrong-session** (`session_user=postgres`) and fails its first evidence write; it never inserts a complete matching RETURNED/RESTOCKED/RELEASED graph. Genuine `ozzyl_app` negatives deny role switch/raw Serial event; same-XID full graph remains untested. The reviewer explicitly returned overall seven-SQL **HOLD**, not PASS. No independent A2 full seven-alternative admission receipt or A6 GO was delivered by this scoped opinion.

### Current protected release gates

Actual Production check: older `ozzyl-billing:candidate-31d8e757`, healthy HTTP 200, 72 installed migration rows and unchanged canonical ledger SHA-256 `926eb3ad6275f77aeb298df2f3e6bdd543aef68ad46eb55361f9860096515ca7`. The 87+145=232 proposal remains NOT ADMITTED, `productionSqlAuthorized=false`, `releaseReady=false`.

Paired R2 receipt metadata has one DB and one private-media archive with 17-second separation, but no new current exact-SHA independent ciphertext retrieval/decryption/isolated restored-app verification. POS host `CI=1`; protected CP88 guard unchanged and unbypassed; authorized Remote Desktop devices currently OFFLINE. No actual connected Android 10/scanner/printer/merchant stock witness. Required A2 seven-SQL, A6 whole-V1, encrypted independent recovery, applicable real physical merchant acceptance and combined deployment gates remain HOLD/BLOCKED. **Production not migrated/deployed.**

## Risk-based evidence reuse

Original 8/8 Pharmacy and original 5/5 supplier Finance, funded exchange and separate G16 positive source-identical receipts from older reviewed commits are not rerun merely because these test-only QA scripts changed. R04 and SQL denial checks are the exact newly relevant tests. No source SQL checksum or customer data was changed.
