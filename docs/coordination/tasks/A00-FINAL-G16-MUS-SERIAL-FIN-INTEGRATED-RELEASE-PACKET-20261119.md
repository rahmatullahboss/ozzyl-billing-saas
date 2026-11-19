# A00-FINAL — G16 + MUS/Serial + Finance integrated source and release decision

**Review date:** 2026-11-19 (Asia/Dhaka)
**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Integration branch:** `integration/a00-final-g16-mus-serial-fin-20261119`
**Isolated worktree:** `/data/pos/ozzyl-a00-final-g16-mus-serial-fin-20261119`
**Exact final commit:** resolve the tip of this immutable release-packet commit with `git rev-parse HEAD` and `git ls-remote origin refs/heads/integration/a00-final-g16-mus-serial-fin-20261119`; the packet deliberately does not embed its own self-referential commit hash.
**Decision:** **NO-GO**. Source integration and focused tests advanced; complete business workflows, independent certification, migration admission and hardware proof are **not** complete. No production migration, G16 activation, main merge, or live deployment.

## 1. Verified source inventory and ownership

| Owner | Source ref at integration | Adoption |
| --- | --- | --- |
| GitHub main | `309d17871b4cb53abed16f3d2a13f59908afae0d` | Ancestor of the A00 candidate; not modified |
| A00 review PR #110 | `df71da64731c4aedb6f141a8087d70da9de07ca6` | Parent of new isolated worktree |
| FIN-P0 | `1d45e23da479e6029b21e51730507a8bd7e35845` | Merge commit; original invoice/payment BEFORE INSERT source and cash-shift attribution |
| SERIAL-P0 | `e0c93cf0ce7611d90dabef772580ea6921635338` | Merge commit; deterministic immutable sealed carton/box/piece planner and tests, **not** database persistence |
| MIG-P0 | `f7b1e097e8793d63b02716c95a3f683243c28170` | Merge commit; independent migration review with explicit HOLD |
| STOCK-P0 | `task/stock-p0-location-lifecycle-20261119`, parent `df71da64`; 5 modified + 5 untracked files, no remote branch at intake | Read-only byte-identical snapshot of agent WIP into A00 worktree, **not** independent signed handoff; original agent worktree unchanged |

All merges were non-force on a newly created worktree. Existing `/data/pos/ozzyl-billing-saas`, other worktrees, remote main, and other agents' dirty state were preserved.

## 2. Executable integration actually performed

1. Kept a single original Fastify invoice/payment/cash-shift ledger and original invoice writer. Applied FIN-P0's pre-INSERT issue and payment branch source and shift branch stamp. Finance BEFORE INSERT guards stay enabled in disposable ACTIVE tests.
2. Imported STOCK-P0's original `src/retail/purchase-routes.ts` integration and the restricted `g16_post_canonical_grn` candidate function. Original accepted GRN, global `stock_movements`, location `location_stock_events`, and global stock update share one transaction. No independent second stock ledger. The original tracked-order/cycle-count/supplier-return paths **fail closed** in ACTIVE mode, not fully supported.
3. Fixed a real combined-schema mismatch in `sql/candidates/g16_location_runtime_UNNUMBERED.sql`: immutable `location_stock_events.source_kind` CHECK now permits `GRN`. Previously original GRN failed with `G16_RECEIPT_CONFLICT`; PG18 server revealed `location_stock_events_source_kind_check`. This is a **changed unnumbered candidate hash**, not an applied migration or authority to enroll it.
4. Reused SERIAL-P0's `shared/serial-physical-pack-plan.ts` for exact piece conservation, source/receipt/batch/expiry lineage, open/repack immutability and duplicate IMEI denial. It is deliberately a **pure planning layer**; physical container/piece SQL persistence, atomic audit and original serial sales/returns need further implementation.
5. Fixed original Cash Shift UI/API branch selection contract: `src/retail/cash-shift-routes.ts` now includes authoritative `g16Active` on current-shift response; `web/retail/CashShifts.tsx` loads authorized branches and requires explicit branch for ACTIVE opening. Runtime OFF/LEGACY sends no branch. Authenticated Fastify PG18 verifies ACTIVE mode and branch-list readback; an authenticated Chromium end-to-end Cash Shift opening was **not** separately certified.
6. No production numbered migration was created, no feature enabled and no legacy financial history invented.

## 3. Fresh QA matrix on combined executable A00 source

| Verification / exact command | Result | Boundary |
| --- | --- | --- |
| `npm ci --no-audit --no-fund --prefer-offline` | **PASS** | Isolated workspace only |
| `npm run typecheck` | **PASS** | Final integrated source |
| `npm run build` | **PASS** | React/Vite + original Fastify API; non-blocking Rollup bundle warnings |
| `node --import tsx --test tests/serial-physical-pack-plan.test.ts tests/g16-stock-compatibility.test.ts tests/g16-finance-origin.test.ts tests/g16-finance-report.test.ts tests/cash-shift-reconciliation.test.ts tests/cash-refund-payout-contract.test.ts tests/g16-branch-warehouse-contract.test.ts` | **PASS: 60/60** | Narrow combined contracts, including planner-only serial tests |
| `G16_QA_PORT=55847 node --import tsx scripts/g16-pg18-runtime-qa.ts` | **PASS: 34/34** | Fresh disposable loopback PostgreSQL 18, real original authenticated Fastify checkout and Cash Shift, Finance guards, FORCE RLS, session/branch revocation, simultaneous sale/transfer, idempotency and rollback |
| `G16_QA_PORT=55847 node --import tsx scripts/g16-original-grn-pg18-qa.ts` | **PASS: 11/11** | **Same** disposable PG18 database/source, post-G16 suite; authentic purchase HTTP, global + location + original stock movement atomicity, rollback, concurrency, LEGACY fallback |
| Disposable `NODE_ENV=test node --import tsx src/migrate.ts` with localhost `g16qa` owner/app URLs | **PASS: applied 0 / skipped 87** | Checksum replay of existing 87 manifest entries; **does not** admit unnumbered candidates |
| `node --import tsx --test tests/a00-g10-candidate-namespace.test.mjs tests/cp80-forward-only-migrations.test.ts` | **PASS: 9/9** | Scoped namespace and forward-only history checks |
| `node --test tests/a00-electronics-mus-namespace-audit.test.mjs` | **PASS: 4/4** | Correctly detects historical collisions; collision detection is not certification |
| `npx playwright test -c browser-tests/pos-elec05-serial.config.ts` | **PASS: 4/4** | Serial chooser desktop + 390px mocked harness; not a physical pack persistence/real-device flow |
| `node scripts/g16-chromium-ui-qa.mjs` | **PASS: 6/6** | Mocked G16 transfer/owner/cashier Chromium + Capacitor-sized viewport; **not** authenticated real G16 browser workflow |
| `npx cap sync android`, `npm run mobile:android:doctor` | **PASS** | Built shared Web asset copied into Capacitor Android; **not** emulator/APK/physical scanner/printer QA |
| `git diff --check` | **PASS** | Source consistency |

### Failed/blocked release gates, not falsely labeled PASS

| Gate | Result | Required evidence or exact source |
| --- | --- | --- |
| FULL ACTIVE tracked order, partial delivery/reservation, later collection and refunds/void/exchange | **FAIL (incomplete)** | `src/order-delivery-routes.ts` currently calls `assertG16OriginalStockFlowSupportedTx`; `src/branch/g16-stock-compatibility.ts` rejects `TRACKED_ORDER`; FIN-P0 handoff explicitly lists original missing writers; `src/retail/cash-refund-payout-routes.ts`, `src/order-full-return-repository.ts`, `src/order-partial-return-repository.ts` need exact branch/ledger integration |
| Complete location stock lifecycle, count and supplier returns | **FAIL (incomplete)** | ACTIVE `STOCK_CYCLE_COUNT` and `SUPPLIER_RETURN` intentionally fail closed in `src/branch/g16-stock-compatibility.ts`; GRN and transfers proven but not a complete business lifecycle |
| Serial physical carton/box/piece persisted custody + stock movement, returns | **FAIL (incomplete)** | `shared/serial-physical-pack-plan.ts` explicitly has **no SQL writer**, no canonical atomic persistence/audit; separate planner PASS cannot certify full custody |
| Original Finance/writer reconciliation on full refund, late payment, payout and shift | **FAIL (incomplete)** | FIN-P0 handoff and original source: `src/retail/cash-refund-payout-routes.ts`, original order/refund writers; current combined HTTP QA covers immediate checkout and cash shift, not the complete settlement graph |
| COGS/margin original sidecar during G16 posting | **FAIL (needs investigation)** | In disposable PostgreSQL 18 logs: `COGS_SIDECAR_SKIPPED: SQLSTATE 42501`, `permission denied for table cogs_product_valuations` from `cogs_record_stock_movement()`. No privileged grant broadening or warning suppression performed. Independent Finance/stock owner must verify accuracy |
| Four/five candidate SQLs + MUS serial bridge in a **single** fully populated integrated PG18 | **SKIP / not certified** | Tests cover location + immediate + Finance + subsequent GRN SQL, but do not integrate the pure serial physical planner into a real canonical SQL writer or stage all remaining candidate SQLs |
| All installation historical migration audit and globally reserved, approved manifest admission | **FAIL (MIG-P0 HOLD)** | See `docs/coordination/tasks/MIG-P0-INDEPENDENT-LINEAGE-AUDIT-20261119.md`: running DB evidence 72/72 to 086, PR source 87 through 101, legacy 087–092 collisions, other installations/stopped volumes unknown, unnumbered G16/Finance/GRN/MUS candidate files not admitted. No installed history mutated |
| Independent same-final-SHA Security + FORCE RLS review | **SKIP — approval missing** | Targeted security assertions PASS, **independent written approval not obtained** |
| Independent same-final-SHA Stock/Serial conservation review | **SKIP — approval missing** | Focused test PASS, **independent written approval not obtained** |
| Independent same-final-SHA Finance/Cash settlement review | **SKIP — approval missing** | Focused test PASS, **independent written approval not obtained** |
| Authenticated full G16 Chromium multi-branch sale/GRN/refund/shift journey | **SKIP** | Authenticated Fastify APIs PASS; browser tests performed are **mocked/harness only** |
| Physical Android emulator, APK/AAB, printer/scanner, signed distribution | **SKIP** | Capacitor sync/doctor PASS only; real devices and hardware/provisioning not tested |
| Live production migration, activation, main merge, deployment | **SKIP by explicit owner restriction** | No release authority while P0 gates open |

## 4. Additional migration and environmental caveats

- G16 SQL remains in `sql/candidates/`, including `g16_original_grn_UNNUMBERED.sql`; these are **not enrolled** in `src/migration-manifest.ts`, not approved as production migrations, and not run on any production DB.
- MIG-P0 reviewed the 72 installed historic entries and 87 proposed source entries; all-installation inventory is **unknown**. Preserve historic checksums and additive bridges if old 087+ was deployed at any site. Never silently renumber, drop an old history or infer a 72-entry prefix at a different installation.
- New physical source event `GRN` does not approve all migrations; candidate schema and script hash changed after the old MIG-P0 review SHA. A new exact candidate hash review is mandatory.
- Final A00 source contains copied STOCK-P0 WIP; it did not originate from a committed agent handoff. Owner must reconcile if STOCK-P0 later commits a newer divergent branch.
- The 34+11 tests are real PostgreSQL 18 checks using synthetic disposable data; production recovery/backup receipts and other installation fixtures were never asserted from those PASS totals.

## 5. Independent approval register (do not fabricate)

| Review | Same final SHA signed approval |
| --- | --- |
| Security / FORCE RLS / privileges | **NOT RECEIVED** |
| Original Finance / settlement / margin | **NOT RECEIVED** |
| Stock + Serial physical conservation | **NOT RECEIVED** |
| MIG installation authority | **HOLD, historical audit only** |
| Android hardware / production operator | **NOT RECEIVED** |

**Unambiguous release verdict: NO-GO.** Keep all G16/MUS/advanced Serial/Finance feature flags OFF. Do not merge this branch to `main`, apply numbered/un-numbered SQL to live installations, release an Android artifact, or deploy production while the P0 blockers and independent approvals remain open.
