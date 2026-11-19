# A00-FINAL R2 — G16 + MUS/Serial + Original Finance integrated source (HOLD)

**Date:** 2026-11-19 (Asia/Dhaka)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`

**Branch:** `integration/a00-final-g16-mus-serial-fin-r2-20261119`

**Starting original A00:** `57430dc41c4efe8afe1d0869d999433ce9e2c6f3`, older Draft PR #110 parent `df71da64731c4aedb6f141a8087d70da9de07ca6`

**Exact release candidate SHA:** use `git rev-parse HEAD` **after** this report is committed; reviewers must bind their signoff to that final SHA.
**Verdict:** **SOURCE RELEASE HOLD / NO-GO**. No independent final-SHA signoffs. Do not merge main, enroll or apply live SQL, activate flags, deploy, or treat tests as proof of production hardware behavior.

## Intake, ownership and manual integration

- Fetched `origin/main` and all active 2026-11-19 agent branches. Preserved the previous clean A00 worktree and every other agent's dirty work in a **new isolated R2 worktree**. `main` had five newer receipt QR commits; merged those, preserving existing MUS invoice selling-unit snapshots and QR print logic after a manual `web/InvoiceTemplates.tsx` import resolution.
- Integrated **STOCK-01** `0526f1f1` witness/opening-proof source, **MIG-P0** `55e532a2` read-only audit and populated rehearsal, **STOCK-02** `e8be0504` original tracked-order writer, **SERIAL-P0** `e5f97204` exact pack metadata + original receipt source; **FIN-P0** `5d53e69e`, `416692a3`, `95546365` latest source. The existing A00 Finance baseline `1d45e23d` remains.
- Manually resolved Finance/STOCK-02 conflicts in original `src/order-delivery-repository.ts` and `src/order-delivery-routes.ts`: only one original `scopedTx` and canonical invoice/payment, original Stock engine, original electronic serial custody, original shifts and original immutable stock events. No duplicate ledgers or new checkout engine.
- **Physical PCS original orders:** require authenticated G16 source location; create/reserve/handover/unpaid cancel use STOCK-02; ACTIVE initial payments and later physical collection fail closed pending FIN/Stock joint review. **Non-stock service orders:** use FIN-P0 branch-authenticated issue, initial/later payment and unpaid void. Guard ambiguous branch, customer location and direct old writer bypass.
- Corrected a real signature regression exposed by disposable PG18 (Finance-origin principal must remain the seventh `cancelOrder` argument, with optional physical source context last). Corrected STOCK-01 guarded witness TypeScript null narrowing. Corrected older original-GRN QA expectation from prior 409/G16_TRACKED_ORDER_LOCATION_WRITER_REQUIRED to the newer, more precise 422/G16_ORDER_LOCATION_REQUIRED.
- The alternate `origin/task/stock-p0-location-lifecycle-20261119` `3b73eaa5` is **not blindly merged**: its overlapping tracked-order SQL/source writers conflict with STOCK-02's selected original tracked writer. Its original GRN base was already incorporated into `57430dc4`; its independent delta requires Stock ownership reconciliation, not two production paths.

## Fresh R2 evidence (isolated, not production)

| Layer / actual test | Observed result | Qualified scope |
| --- | --- | --- |
| `npm ci`, `npm run typecheck` | PASS | Source build; final rerun required after any code change |
| `npm run build` | PASS | Web/Vite + Fastify bundle; nonblocking bundle-size warnings |
| Focused opening + pack persistence + stock + Finance origin + G16 guards | **35/35 PASS** | Unit/adapter, **not** real PG18 custody |
| Legacy order security/concurrency/returns, serial planner, MUS print, cash reconciliation, QR raster decode | **62/62 PASS** | Focused original-source and web/print tests |
| `tests/mig-p0-readonly-installed-ledger.test.mjs` under `node --import tsx --test` | **8/8 PASS** | Read-only audit safety, collision and unknown-history fences |
| Original G16 + Finance `scripts/g16-pg18-runtime-qa.ts` | **36/36 PASS** | Disposable PG18, baseline 87 migration entries + G16 location/immediate/Finance candidates, authenticated Fastify, concurrent stock/cash, restricted COGS and refund payout, RLS |
| Original STOCK-02 `scripts/g16-tracked-order-pg18-qa.ts` on **same DB** | **13/13 PASS** | Unnumbered tracked writer; unpaid PCS, 2-branch negatives, race, authenticated Fastify |
| Original supplier GRN `scripts/g16-original-grn-pg18-qa.ts` on **same DB after combined DDL** | **11/11 PASS** | Original accepted receipt, AP movement, replay/rollback, Fastify owner/location gates |
| `scripts/a00-final-combined-candidates-pg18-qa.ts` on **same DB** | **4 additional candidate SQL apply, FORCE RLS PASS, source manifest still 87** | Added original GRN, witnessed opening, SERIAL pack, and MUS serial-count SQL; **DDL coexistence only**, no combined full serial sale/return |
| `scripts/mig-p0-populated-pg18-rehearsal.mjs` | **PASS** | *Separate* disposable synthetic PG18: 72→87, replay 0/87, backup/restore, forced mid-upgrade rollback, recovery; not per-installation certification |
| `scripts/g16-chromium-ui-qa.mjs` | **6/6 PASS** | Mocked desktop and Capacitor-sized viewport, **not** native Android hardware or authenticated live backend UI |

Disposable PG18 fixture was on loopback `127.0.0.1:55718/g16qa` for the combined DDL/original writers. The QA script refuses real env database URLs; it does not alter migration manifests. No production DB writes were performed.

## Coverage / release gates

| Gate | R2 status | Missing release proof |
| --- | --- | --- |
| Existing `main` QR + invoice selling-unit source | **Integrated / unit PASS** | Device print/UAT, no specific production activation |
| G16 immediate sale + original Finance branch and cash shift | **Targeted real PG18 PASS** | Full branch reconciliation across later physical returns, refund, void and drawer lifecycle |
| STOCK-01 witnessed opening evidence | **Source + unit PASS / HOLD** | Real source event/witness-to-STOCK-02 trust-boundary linkage, legacy reservation cutover proof at each installation |
| STOCK-02 unpaid tracked PCS reserve/handover/cancel | **Real PG18 + Fastify targeted PASS / HOLD** | Paid tracked orders, returns, owner adjustment, multi-location/branch fulfillment and serial integration |
| Original supplier GRN | **Real PG18 + Fastify targeted PASS / HOLD** | Independent source audit and complete partial receiving/supplier reverse integration |
| Physical SERIAL-P0 carton/box/piece metadata | **DDL coexists / HOLD** | G16 ACTIVE `PACK_G16_LOCATION_WRITER_REQUIRED`; original sale, partial delivery, warranty, refund/return, transfer and reversed custody not end-to-end certified |
| MUS selected units / exact serial piece counts | **DDL + presentation tests PASS / HOLD** | Real packed-unit serial sale/return and original stock/Finance lifecycle with real actor concurrency |
| Security/RLS | **DDL FORCE-RLS + selected role negatives PASS / HOLD** | SERIAL candidate intentionally grants `ozzyl_app` direct pack metadata `INSERT` but no DELETE/event UPDATE. Prove anti-forgery/source-authority under an independent Security review; do not equate FORCE RLS with authorized provenance |
| FIN-P0 full money, cash shift and adjustments | **Partial original writer PASS / HOLD** | Physical order payments/returns/refunds/exchange, COGS, drawer/shift close/handover, cross-branch GL/bank reconciliation |
| MIG-P0 forward-only lineage | **Synthetic rehearsal PASS / HOLD** | Installed 087–092 collision disposition; unknown/stopped/other installed DB histories; source hashes, signed grants, numbered admission and populated combined migration rehearsal |
| Web/Chromium / Android | **Mocked Chromium 6/6 PASS / HOLD** | Authenticated multi-branch current UI matrix and real Capacitor/native scanning/Bluetooth/USB receipt hardware |
| Final independent approvals | **MISSING / HOLD** | Stock + Finance + Security owner signatures **on the same final SHA**, plus migration-ledger and hardware acceptance |

## Source-only restrictions

All candidate migrations remain **UNNUMBERED/UNREGISTERED**, including STOCK-02, opening counts, G16 Finance/GRN/location, MUS serial and SERIAL-P0; G10 102/103 remain proposals. Re-running QA against synthetic PG18 never authorizes moving SQL into `src/migration-manifest.ts` or installing it on any live DB. **G16, physical SERIAL pack persistence and other new production capabilities remain OFF.** No `main` merge, no live data migration, no deployment.

**Disposition:** Precise **HOLD** pending original physical return/refund/serial lifecycle engineering, independent direct-pack privilege review, witnessed STOCK-01/02 source coupling, all-installation migration admission and actual Web/Android hardware acceptance. PR remains DRAFT until the exact source gates close. This document records the achieved narrow tests without changing that HOLD.
