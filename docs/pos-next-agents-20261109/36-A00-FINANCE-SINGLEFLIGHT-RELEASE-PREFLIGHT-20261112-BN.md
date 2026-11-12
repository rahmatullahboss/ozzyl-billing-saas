# Cash Drawer + Supplier Return — exact production-base app-only release checkpoint

**Date:** 12 November 2026 (Asia/Dhaka)
**Owner:** A00, Ozzyl Billing Release Integration
**Mode:** READ-ONLY status / independent reviewer handoff, **NOT approval**

## Context

The owner has explicitly completed all intended **printing, barcode and repeated scanning** workflows. Do not reopen those issues.

A real **finance UI double-submit defect** was reproduced in Chromium: two Open Shift clicks in the same browser task generated **two POSTs**, not one. The fix adds synchronous `inFlight` locks to the React `CashShifts` and `SupplierPurchases` components, while preserving API idempotency keys and all accounting/backend behavior.

- **GitHub main integration:** `762f86e3d9203af3adda5ce495eb26847611a79e`.
- **Production-compatible candidate source:** `27f9d44ff6490d10e07feaf4505e6f39a86ecc31`, exact parent `8da2013d5b49895d9f3682a0248b01c1f0703b01`.
- **Candidate image:** `ozzyl-billing:qa-g11owner-finance-singleflight-27f9d44`; immutable ID `sha256:b2c4ee315bb8fe8bb07bd5842a5e91333d31906b86b8a882c2031c3afff394c1`.
- **Running G11Owner image at review:** `sha256:7c5b873ca299c3840cddddce500431115944bb692bcf2412151bd9fb5fed961c`, source checkout `/data/pos/ozzyl-billing-release-g11owner-20261112`, source SHA `8da2013d5b49895d9f3682a0248b01c1f0703b01`.
- **Two production changes only:** `web/retail/CashShifts.tsx` and `web/retail/SupplierPurchases.tsx`. Source matches main's components. No SQL, Fastify route, financial formula, ledger, authorization, build dependency, Docker config or third-party printing change.
- **Compiled backend hash:** both candidate and running image `e952905f6bb8097ac40e45b6000528f55790d69e16837549755f8ff3b3234a44`.

## Independent read-only release gate

New `scripts/a00-finance-singleflight-hotfix-preflight-readonly.mjs` always exits **2 = HOLD**, regardless of evidence, and does not deploy or authorize cash. It validates exact commit parent + changed file allowlist; same source bytes as current main; tagged candidate image SHA and OCI revision; running Docker image/checkout/health; candidate/running Fastify artifact hash; read-only 60/60 migration checksum/prefix; latest paired encrypted DB/media backup freshness.

**Executed local result:** `HOLD_RELEASE_NOT_AUTHORIZED` with all automated evidence flags **true**: source scope, exact candidate image, running base, backend parity, canonical migration 60, fresh paired backup marker `2026-11-12T03:25:01.132Z`. The probe itself does not mutate production data, cash, media, backups or Docker.

`node --test tests/a00-finance-singleflight-hotfix-preflight.test.mjs`: **10/10 PASS**. Includes altered SHA/parent/diff, image mismatch, runtime changes, backend divergence, migration inconsistency, unpaired backups, and synthetic all-green evidence still HOLD.

Separate exact source QA (same two UI components): `POSNEXT03_BROWSER=1` **52 native/API PASS, 2 environment-gated SKIP + 1/1 Chromium PASS** (double Open Shift submits **one** request); `POSNEXT04_BROWSER=1 POSNEXT04_BROWSER_SPEC=paid` **66/66 native/API + 1/1 Chromium PASS** (double refund receipt Save submits **one** request). TypeScript and Fastify/Vite build PASS.

## Why the existing G11/065 recovery evidence does not release this candidate

A previous genuine encrypted PostgreSQL + private-media R2 restore rehearsal succeeded on G11/065 source SHA `ad609615a2682c4f71356c93d8ea4452901aedc1`, preserving a production-copy fingerprint and independent media bytes. That is substantive evidence for its **own** source and backup snapshot. It is **not** an exact-SHA, separately signed `27f9d44...` application release recovery or rollback approval.

The finance candidate does not add migration 065; **production is still on 60/60**. Do not deploy moving `main` with unrelated source-only G11/065 financial changes, or replace the current G11Owner image before confirming that other agents have not already updated the release.

## Required human release gate / non-CI instructions

1. Authorised release reviewer checks running image and live source have **not changed**, candidate image still equals the pinned immutable digest, and source contains exactly the two frontend edits. Re-run the dedicated **read-only** preflight and inspect every blocker (exit 2 is intentional).
2. Independently review encrypted R2 PostgreSQL + private-media recovery at this exact candidate/source image version and paired backup timestamp, including 60 migration checksums, non-privileged role and restore financial totals. No R2 write or migration is justified by this read-only checklist. Store signed evidence privately, not tokens/customer PII in GitHub.
3. Record production owner approval, exact release/rollback window, fallback image **by immutable ID**, environment compatibility, and an app-only deployment plan that preserves Postgres, media, Cloudflare route and Cash Drawer ledger. Review the expected short restart/rollback conditions.
4. Only after this approval, promote the **exact** two-file patch candidate (not moving main), verify actual running image ID, `/api/ready`, anonymous auth denial, and one intentional authenticated test flow. Reconcile real cash only when actually counted; do not simulate physical payments on production.
5. Owner acceptance remains separate: count a real Cash Drawer opening/closing float and compare exact poisha and audit; verify Supplier Return AP offset vs manually recorded refund without pretending a bank settlement occurred. Cashier and foreign shop must not access Owner-only payout, as already verified in disposable QA.

**Verdict:** software and immutable candidate preflight PASS, **production release still HOLD** pending independent exact-SHA recovery/release/rollback approval. Printing/barcodes/repeated scans DONE. No live Docker restart, financial mutation or R2 object change performed by this handoff.
