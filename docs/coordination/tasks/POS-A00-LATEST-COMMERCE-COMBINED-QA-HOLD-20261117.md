# A00 — Latest Non-Electronics + Shop Capability Combined Source QA

**Date:** 2026-11-17
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Integration branch:** `integration/a00-commerce-latest-parent-20261117`
**Code-tested merge SHA:** `3297296b0116afe362f5bf28119871415fa25c2c`
**Review bases:**
- Capability authority PR #82 `task/a00-commerce-shop-capability-20261117@822a087e`
- New Non-Electronics A00 head `integration/a00-non-electronics-final-20261116@71c4222d` (second actual merge parent; same source tree as `d38a4ddc`)
- Existing combined Electronics/MUS PR #77 at `6d47e3a7`
- Main at last inspection `2125f37e`

## Actually integrated

A genuine `git merge --no-commit --no-ff` was performed in a separate,
clean A00 worktree, found **no textual conflicts**, reviewed overlapping
`src/app.ts`, canonical G10 settlement ports, MUS bundle expansion,
tracked partial return and RI read-only COGS source, and committed a
two-parent merge without changing the canonical main or any deployed SQL.

This includes:
- Existing MUS 087–094, Electronics 095–100 and proposed shop capability
  101 source **without editing previously applied SQL bytes**.
- Read-only original-sale refund proof and current-page RI06 CSV export;
  never fabricate missing historical cost.
- G10 restricted atomic settlement, manual drawer downgrade payout,
  partial returns, zero duplicate stock/financial posting, no ordinary
  tenant finance authority bypass.
- MUS/G11 server-resolved coupon canonical money for shop-owned checkout,
  not browser bundle placeholder totals.
- G16 independent runtime/Android QA and production schema-ledger audit
  **evidence**, not G16 production enablement.
- A00 per-shop activation and immutable command/event RLS from PR #82,
  including lost-ACK, duplicate key, stale-version and revocation race checks.

## Exact-source verification

- `npm run typecheck`: PASS.
- `npm run build`: PASS, nonfatal bundle-size warnings.
- G10/RI/MUS combined focused tests: **31 PASS, 0 FAIL, 1 SKIP** (the
  explicitly opt-in PG18 capability test is run separately below).
- Additional G10/client/cash-refund/invoice/capability focused tests:
  **36/36 PASS**.
- Real synthetic PostgreSQL 18 **87 forward-only candidate migrations**,
  checksum replay, FORCE RLS/privileged role checks and actual Fastify
  payment/invoice smoke: PASS.
- Real PostgreSQL 18 restricted owner-only capability mutation, two-shop
  RLS, immutability, exact idempotency replay, concurrent same/different key
  races and owner revocation during pending writer wait: PASS.
- Real PostgreSQL 18 Serial/IMEI GRN, sale/handover/return, shop opt-out
  before new serial profile and read-only capability status: PASS.
- Real PG18/Chromium 11 EMI/Public invoice scenarios including shop-wide
  1,002-plan report, 390px mobile, cashier and foreign shop denial: PASS.
- **G10 genuine restricted canonical writer** runner invoked using the
  required TypeScript loader and exact source SHA:
  `node --import tsx scripts/agent06-g10-079-real-pg18.mjs --isolated-only 3297296b0116afe362f5bf28119871415fa25c2c`
  — PASS; disposable PostgreSQL 18 with **provisional/unregistered 079**
  applied only to that random QA database. Tested real 4,000 cash drawer
  downgrade payout versus 6,000 internal noncash credit, immutable receipt,
  tenant FORCE RLS, duplicate and concurrent payout denial, missing open
  shift denial/rollback, original discount, partial quantity, coupon and
  tax fail-closed, authentic HTTP/390px Chrome and rollback-on-error.
  A direct invocation *without* `--import tsx` failed before executing
  the G10 suite because the TS ESM import could not resolve `src/db.js`;
  the corrected invocation PASS is recorded, not a hidden application failure.

### Six exact-source native QA shards

Every run creates its own synthetic PostgreSQL 18, local Mailpit,
replays migration/checksums, runs disjoint native test files and checks
source/restore fingerprint & ACLs on another isolated DB before cleanup.

| Native shard | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| 1 | 239 | 0 | 6 |
| 2 | 247 | 0 | 6 |
| 3 | 198 | 0 | 3 |
| 4 | 193 | 0 | 2 |
| 5A + 5B | 149 + 91 | 0 | 1 + 2 |
| 6A + 6B | 88 + 108 | 0 | 2 + 8 |
| **Combined** | **1,313** | **0** | **30** |

Shard 5 and shard 6 are split into deterministic, nonoverlapping
file partitions because the full one-shot QA process can exceed the
110-second per-command limit. All 8 partition executions returned
`A00_ELECTRONICS_DISPOSABLE_PASS`, with Docker/mail cleanup.

### Android emulator build and native instrumentation

On the **same tested A00 source** (after the docs-only evidence commit):
- `npm run mobile:android:sync`: PASS, rebuilt Web/API and copied current
  Capacitor assets with plugins.
- `npm run mobile:android:release:preflight`: PACKAGE_CONFIG_PASS;
  `npx cap doctor android`: PASS.
- `ANDROID_HOME=/opt/android-sdk ./gradlew :app:assembleDebug --offline`:
  **BUILD SUCCESSFUL, 112 tasks**. This is a synthetic debug APK,
  **not** a signed production or Play Store artifact.
- `npm run mobile:android:qa`: **9/9 native emulator instrumentations
  PASS** against the dedicated `ozzyl_billing_cap8_qa` AVD,
  `emulator-5560`. Tests cover two restart-cookie checks,
  native session/auth-token handling, private PDF URI sharing, native
  camera-above-product-list without forced keyboard, actual login WebView
  and read-only API screen, guest invoice draft after WebView restart,
  route-scoped print/share denial and user-picked PDF document sharing.
  Emulator was already running; it was **not reset or uninstalled**.
- These tests do **not** certify a real POS merchant billing write over
  Android→Fastify/PG18, Bluetooth/USB cut/thermal printing, physical
  barcode scanner, live provider/SMS or release signing.

### Independent production-read-only evidence

Non-Electronics A00 independent read-only audit of the **one running**
POS PostgreSQL database showed **72/72 filename/SHA256 match** and
**zero registered 087+**; reference
`docs/coordination/tasks/POS-A00-RUNNING-MIGRATION-LEDGER-SHA256-READONLY-20261117.md`.
This result does NOT cover QA/pilot, archives, or other installations,
and does NOT authorize application of candidate 087–101.

## Current release decision: **HOLD / NO-GO**

1. Apply NO schema to production: 087–101 remains a source-only candidate
   until every relevant installed database ledger and backup has been
   checked for conflicting 087+ history. No existing recorded filename,
   checksum, byte or order may be rewritten.
2. G10 restricted real physical drawer payout works in **disposable PG18**
   using unregistered candidate 079, but final globally approved
   migration-number reconciliation, restricted real-deployment executor
   provisioning, and independent finance signoff are still missing.
3. G16 branch/location transfer, G12 held cart, G13 evidence reconciliation,
   RI physical COGS amendments and post-094 pharmacy SQL remain
   separately approved/candidate only, not implicitly activated.
4. MUS BOX/CARTON >1 physical serial allocation, handover and original
   partial return remain fail-closed until per-piece conservation and
   financial/IMEI matching receive dedicated end-to-end certification.
5. Thirty skipped specialist QA cases remain explicit SKIPs, not PASS.
   Physical Android/Bluetooth/USB printer, real SMS provider/recipient
   consent and callbacks, real-device scanner, independent privileged
   role/security and deployment restore/cutover checks remain open.
6. Latest canonical main and subsequent agent writes must be rechecked
   before any final main merge, tag or release.
7. Neither this source branch nor previous Draft PRs authorize a production
   financial posting, live SMS, applied migration or deployment.

**Disposition: reviewable integrated candidate, clean full native synthetic
QA, zero production mutations. Keep Draft PR and release hold.**
