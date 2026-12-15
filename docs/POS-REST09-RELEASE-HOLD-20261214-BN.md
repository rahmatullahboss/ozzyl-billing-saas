# REST-09 — Release acceptance and hold ledger

**Date:** 2026-12-14 (Bangladesh). **Owner:** POS A11. **Branch:** `task/rest09c-kitchen-consumption-writer-20261214`.

## PKR server and REST-09 workspace access — `$pos` connector only (Owner directive, 2026-12-15)

**Current binding:** Use the connected **`$pos` (Pos/CodexPro) connector**, not Desktop Commander / Remote Desktop Commander, for ChatGPT access to the Owner's **PKR server**, POS repository files and local execution. Begin with `Pos.open_current_workspace`; the configured default `/data/pos` may be a parent directory, not a Git checkout. Use `Pos.open_workspace` only for an explicitly allowed, verified POS repository root, then follow the loaded `AGENTS.md` instructions. Use Pos `tree/search/read` for inspection, `write/edit/apply_patch` for approved changes, `git_status/show_changes` for review and the connector's allowlisted `bash` for targeted QA. Do not request Desktop Commander startup or SSH credentials as a substitute.

**Actual 2026-12-15 connector evidence:** `Pos.open_current_workspace` returned `/data/pos` successfully but reported **not a Git repository** at that parent. Attempting to open `/data/pos/ozzyl-billing-saas`, followed by `Pos.list_workspaces`, returned **connection timed out**. This confirms connector registration and an initial workspace response, **not** repository checkout or authenticated PG18/HTTP/Browser QA. Mark the host operation `POS_CONNECTOR_UNAVAILABLE / REPO_NOT_VERIFIED` until a successful subsequent call; don't substitute GitHub-only inspection for local QA.

**Host identity:** Owner refers to **PKR server**. Historical QA instructions refer to `pcare`; **do not assume those names identify the same host**. When Pos reconnects, verify hostname, correct repo/worktree, branch SHA and `scripts/require-local-qa-host.mjs` before any pcare-specific acceptance. Never falsify a hostname or disable the guard for convenience. If the approved PKR server differs from the required test environment, record a host-contract blocker until the legitimate approved path is reconciled.

**Release acceptance through Pos after workspace access is restored:**
1. Confirm authorized hostname, checkout and current Main/PR #156 SHA with connector-backed inspection; preserve independent worktrees and never force-overwrite others' changes.
2. Run only necessary new Refund Retry tests, TypeScript/Web, canonical SQL348 + historical PG18, Owner/Cashier authenticated HTTP/Browser, cross-tenant isolation, concurrent first-post/replay and atomic rollback tests. Record actual command, exit code and exact source tree.
3. Resolve canonical `/bills`, recorded-refund-vs-Void policy and external settlement distinction. The SQL Refund records only an accounting event: **no bank/cash/mobile transfer and no raw ingredient restock**.
4. After affected gates PASS, coordinate reviewed non-force Main integration and protected cutover; leave both refund and ingredient authorities default OFF pending approved activation.

**If Pos times out:** continue GitHub source/docs review only, and keep financial release HOLD. Do not use Desktop Commander or hosted CI as fallback. This instruction replaces the previous Desktop Commander access section without weakening transaction or tenant protection.

## Current implementation (unreleased)

1. `343` — tenant-scoped immutable KOT preparation batches, partial portions, ingredient COGS evidence and dispositions. App read-only with FORCE RLS.
2. `344` — narrowly constrained location-based G16 ingredient `OUT` source and surgical extension of the latest SQL202/206 source-aware WAC trigger; legacy Pharmacy/transfer/refund branches not replaced.
3. `345` — default-off Owner-only PG18 prepared ingredient writer, exact KOT/Recipe source, bounded base units, cumulative partial count, original purchase/opening provenance, location/global stock and valuation transaction, exact idempotency.
4. `346` — GL257 canonical debit prepared-food cost / credit raw-ingredient inventory, immutable journal/audit receipts and **deferred commit trigger in the original prepared-stock transaction**. Missing GL account/mapping/owner evidence rolls stock and GL back atomically.
5. `347` — bounded `FOOD_SOLD` disposition in the original canonical Restaurant invoice transaction and explicit Owner-approved `FOOD_WASTE` when the KOT is cancelled, without turning cooked food back into raw stock.
6. Source service and route: Owner-signed PREPARED command and WASTE action. The idempotent replay path excludes the previously committed request batch from the planner's cumulative preview, while SQL independently rechecks its fingerprint and every stock/cost source.
7. Billing safety: published Recipe products remain guarded even when Recipe/Restaurant editing flags are turned off. Normal POS direct bypass has no trust to consume ingredient stock. Default-off prepared billing requires source KOT, exact portions, GL receipt, same-transaction G16 invoice origin, and source-linked SOLD disposition. Non-Recipe/mixed lines and unsupported payment situations must fail closed.
8. Refund/Void safety: regular Retail refund/void cannot restore consumed raw ingredients. The source fence keys on immutable prepared KOT batches **even when SOLD disposition or GL link is unexpectedly missing**.

## Locally verified on disposable PG18

| Focus | Checks | Qualification |
| --- | ---: | --- |
| Pure partial portion planner | 8/8 PASS | Isolated Node, source snapshot/digest |
| Preparation source RLS/immutability | 13/13 PASS | PG18 18.6 isolated |
| Historical SQL202+206 preservation | 15/15 PASS | Surgical source patch + schema, no full historical runtime |
| Physical partial/replay/rollback | 29/29 PASS | **Synthetic COGS trigger** |
| GL257 original journal storage | 32/32 PASS | Actual original journal validator, partial schema |
| Atomic stock + GL transaction | 34/34 PASS | **Synthetic COGS trigger + original GL257 validator** |
| Sold/Waste schema permissions | 25/25 PASS | PG18, original 202+206 patch |
| Sold/Waste transactions | **50/50 PASS** | GL257 original validator and synthetic source; prepared waste retains 400 minor cost without stock restore |
| Cooked-food refund source fence | 3/3 PASS | Isolated Node mock SQL adapter |
| Recipe safety despite flags OFF | 4/4 PASS | Isolated Node mock SQL adapter |

Check counts overlap; **do not sum them as unique end-to-end validations**. Isolated tests use temporary `docker run --network none postgres:18-alpine` containers, removed afterward. No live merchant data or Production schema modified.

## New authentic PostgreSQL18 reconciliation (2026-12-14)

- **333/333 manifest SQL applied successfully** to disposable `postgres:18-alpine --network none`. Exact git blob SHA1 matched **333/333** historical + forward SQL paths after SQL346 period lock permission fix.
- The complete schema's **actual historical COGS202/206 trigger** posted 200 ingredient G base units (on-hand 500 → 300), recognized 400 minor original cost, and committed one GL257 audited 400 debit/400 credit journal. Repeat request returned original receipt without extra stock/GL.
- Owner KOT cancellation classified the prepared batch as `FOOD_WASTE`; original 400-minor expense stayed and no raw stock was restored.
- Second new KOT with deliberately empty GL mapping failed on the real GL commit and rolled back stock, valuation, preparation source and journal, preserving 300 physical on-hand and the one prior GL receipt.
- Discovered and corrected SQL346's original GL260 `SELECT ... FOR SHARE` restricted-period permission mismatch. After adding narrow Owner-checked UPDATE policy and UPDATE(revision) privilege to the no-login poster, the full authentic chain passed.
- Synthetic GL and Waste regressions rerun after SQL346 modification: 32/32, 34/34, 25/25 and 50/50 PASS. Backend TS syntax checks 4/4, flag-off billing guard 4/4 and fail-closed refund source guard 3/3 PASS.
- **Not yet complete:** authenticated HTTP E2E, current-code full TypeScript/Web/Android build, real multi-user browser tests, payment-linked non-restocking Refund/Void recording, audited waste-specific account classification, final UAT. No Production access/mutations.

## REST-09K/L Owner UI and final source-reconciliation work

- Added original Restaurant invoice Refund Readiness read-only service and Owner screen. It compares canonical linked invoice status/paid amount, recorded collection, **original payment cashier/branch/time provenance**, correction/refund/return counts, prepared source, GL batch links and immutable FOOD_SOLD classification; **never permits automatic Refund, Retail return or raw ingredient restock**.
- Added Owner monthly Preparation Food Cost / Food Waste report. Preparation-month original COGS is recorded **once** at PREPARED. SOLD/WASTE/Unclassified are exclusive subdivisions of that original GL expense; Waste is **not** a second expense or a synthetic journal.
- Added canonical Original KOT Prepared Progress view: reads cumulative portions, missing GL batches, remaining portion quantities; the Owner UI no longer defaults to reposting every KOT portion on a partial batch retry. SQL definer remains the sole stock authority.
- Added **15/15 pure source reconciliation tests PASS** in an isolated scratch runner before the payment provenance hardening; **1 additional original payment-custody negative test** is now added but NOT RUN on approved local pcare. Read-model queries executed on a fully migrated disposable PG18 (333/333 schema, real SQL202/206 COGS and GL257 journal), returning the exact 400-minor FOOD_WASTE subset. Full tested source parity still needs local gate attestation.
- **Important release host finding:** the repository's `scripts/require-local-qa-host.mjs` rejected the connected `/data/pos` remote environment with `LOCAL_ONLY_QA_HOST_REQUIRED`. Authorized `pcare` machine is currently **offline**. All remote/disposable results are **exploratory technical evidence**, not the repository's final local-`pcare` acceptance. They must be reproduced on `pcare` before Main or Production.
- Owner UI, authenticated HTTP, full project TS build and Browser QA are still **NOT RUN on approved pcare**. No Production endpoint or stock authority has been enabled.

## REST-09M — Restricted recorded non-restocking Refund candidate (2026-12-14)

- **SQL348 forward-only migration implemented in the Draft PR:** a NOLOGIN `ozzyl_restaurant_refund_poster`, independent `restaurant_prepared_refund_authority` (DEFAULT OFF with no runtime activation grant), immutable original Payment ID/amount allocation and immutable recorded Refund/GL receipt. The original G16 immediate Refund Allocator **cannot** be reused: it mandates one physical G16 Return per invoice line, which is false for prepared food.
- Narrow security-definer candidate accepts only an authenticated Owner matching the raw bearer and signed session, scoped original Restaurant BILLED invoice, original KOT's verified `FOOD_SOLD`/Prepared GL sources, eligible paid nontracked invoice and exact original Payment custodian/branch/time. It performs no raw-ingredient stock movement and calls original source-verified GL264 invoice-reversal + recorded-refund journal in the same transaction. This is a **RECORDED-ONLY refund**, not a bank/mobile transfer or independently verified cash payout; external settlement is reported **UNCONFIRMED**.
- Exact-key replay checks immutable Request and Payment IDs/amounts/methods plus original GL264 journal receipts. Source changes or mismatched prior Refund cause refusal, not a new money operation. Public/ordinary app cannot directly INSERT into the new receipt/allocation tables, execute GL264 or change the independent authority.
- **Disposable PG18 migration + permission QA:** 334/334 full ordered source migrations through SQL348 PASS, 334/334 exact Git blob source parity PASS, 10/10 Restaurant source/Refund tables FORCE RLS, NOLOGIN refund role and absence of app GL/Refund-DML grant verified. These are source/schema checks only.
- **Exploratory isolated Node latest:** 25/25 Retail/Restaurant source-readiness + Food Cost + Refund guard tests PASS. Backend TS syntax-only checks 4/4 PASS; earlier 5/5 recorded-only Refund API service mock tests PASS. Not equal to current-repo TypeScript/Web/Android production build.
- **ISOLATED FULL PG18 ORIGINAL-SOURCE REFUND PASS (2026-12-14):** Complete 334-migration isolated PostgreSQL 18, source-created original Invoice and Payment GL262/263 receipts, original GL264 full Refund journal, SQL348 immutable per-Payment allocation, same-key replay, altered-key rejection, G16 Retail original trigger preservation, and **zero raw ingredient restock** all PASS. A synthetic original Restaurant invoice was inserted through QA fixture; this is NOT the complete authenticated canonical `/bills` HTTP acceptance. Missing original Payment GL causes a full rollback of Invoice status, Refund, Physical Stock and GL. Source-aware original G16 deferrable guard was surgically extended only for verified Restaurant refund receipts, retaining Retail serial/damaged/ordinary safeguards. [Reproducible Refund SQL](../scripts/qa/rest09-full-real-recorded-refund-pg18.sql), [missing-GL rollback](../scripts/qa/rest09-missing-original-payment-gl-pg18.sql). **Outside Cash/Bank settlement is not performed.**
- **No general Restaurant Void/cash disbursement claim:** Existing ordinary Retail physical return/refund path remains denied for cooked food; this candidate only records a reviewed **full** refund when source proves it. Food Waste classification retains original prepared COGS. Any actual payment delivery or general Void workflow is a separate guarded operation.

## REST-09M original non-restocking Refund and expense classification (additional QA)

- Independent HTTP and SQL refund activation flags stay **OFF**. Owner-only read-only capability checks HTTP configuration and authenticated SQL348 authority. A direct ordinary app can neither grant itself SQL authority nor create a Refund GL journal/stock reversal.
- **Additional PG18 negative QA:** a foreign-shop Refund request and attempted direct ordinary-app INSERT into the protected Restaurant Refund receipt were both rejected; existing Retail stock-return finality remained enforced. This does not replace full parallel two-tenant/authenticated HTTP release tests.
- **Original G16 RETAIL protection remains active:** SQL348's checked helper permits a no-stock-return Refund only when an immutable same-transaction Restaurant Refund receipt, original paid source allocation, unchanged FOOD_SOLD/Prepared GL and original GL264 issue reversal/recorded refund are all present. Missing evidence still triggers the historical `G16_IMMEDIATE_REFUND_INCOMPLETE` failure.
- The Owner UI now has guarded **FULL Recorded Refund** with explicit consent, durable same-request-key retry and separate original journal IDs. It prominently states **no external cash/bank/mobile payment is sent**.
- The Preparation-month Cost Report includes `FOOD_REFUNDED` as an exclusive subset of original Prepared COGS, alongside FOOD_SOLD/FOOD_WASTE. It **does not** create a second expense or restore ingredients; a later Refund may change an earlier month's as-of classification without moving the original preparation journal effective date.
- Full 334-migration PG18 report SQL using a Refund fixture returned **400 minor total original cost, 400 minor customer-refunded cost, 0 sold cost, 0 duplicate expense**, verified with an additional assert. [Reproducible report SQL](../scripts/qa/rest09-refund-food-cost-report-pg18.sql).
- These are disposable PG18/source tests and isolated Node checks, **not an approved local-`pcare` current-source build/HTTP/Browser release acceptance**. No Main/Production mutation made.

## Must pass before Main/Production

- [ ] Rebase candidate against verified Main and check no other POS/GL/Pharmacy protected migration or trigger changes have intervened.
- [x] **Full PostgreSQL 18 ordered migration chain:** 334 manifest entries through numbered SQL348; SQL source Git blob parity 334/334 against GitHub candidate. Real SQL202+206 original COGS trigger posted 200 G base units from 500, original source cost 400 minor, GL257 journal debit/credit 400, exact replay, FOOD_WASTE retained COGS without raw-stock restore. Original account mapping omission rejected a second KOT and atomically rolled back all physical, COGS and GL rows. [Exact-source scenario](../scripts/qa/rest09-full-real-cogs-gl-waste-pg18.sql). This is an isolated PG18 real-source **SQL** acceptance, not authenticated browser/production acceptance.
- [ ] Run project-wide API TypeScript, Web/Android TypeScript, production build, auth/HTTP E2E, Owner/Cashier browser regression and targeted Review Approval/AGENTS governance.
- [ ] Verify two-tenant RLS, unauthorized call, simultaneous partial KOTs, concurrent invoice+preparation+refund, shortage rollback, arbitrary crafted SQL input, payment allocation and account/fiscal close.
- [x] **SQL348 original-source PG18 financial-path rehearsal:** Original GL262 Invoice issue + GL263 Payment recording + GL264 Refund reversal/clearing, immutable original Payment ID allocation, exact replay, altered-key refusal, unaffected G16 Retail return finality and missing original GL rollback PASS in disposable full-schema PostgreSQL 18. The non-restocking receipt is **recorded only**, not confirmed external cash/bank payout. **Still release-blocked:** authenticated Owner/Cashier HTTP/Browser E2E on approved `pcare`, canonical Restaurant `/bills` transaction integration, concurrent first-post Refund, two-tenant isolation, merchant cancellation/void policies and real external payout custody verification.
- [ ] Decide whether Food Wastage needs dedicated expense account/reporting rather than present retained COGS+FOOD_WASTE disposition. Add audited GL reclassification only with approved chart mapping and exact journal lineage; never auto-recover consumed ingredients.
- [ ] Complete merchant-facing Owner UI browser acceptance and reporting (the Owner-only PREPARED and WASTE controls and read-only capability API are now implemented in candidate behind both default-OFF flags; unit/browser behavior and recovery UX still need full TypeScript/browser testing).
- [ ] After all acceptance gates pass: reviewed Main merge, database backup/restore gate, migration/app version compatibility, protected deployment and post-deploy smoke. Only then consider flag and merchant opt-in activation.

**Release:** HOLD. Keep `OZZYL_RESTAURANT_PREPARED_WRITER_ENABLED`, `OZZYL_RESTAURANT_PREPARED_BILLING_ENABLED` and `OZZYL_RESTAURANT_PREPARED_REFUND_ENABLED` **OFF**. Keep `restaurant_prepared_refund_authority.enabled=false` (default-off, no routine activation). Keep `restaurant_ingredient_posting_authority.enabled=false` for every shop. Existing REST08 recipe Billing Guard must remain enforced. Do **not** call this candidate Production Live or claim full Refund/Void support.

## REST-09N — Browser-session exact Refund retry (2026-12-14; SOURCE ONLY)

**Unreleased PR #156 candidate.** After a POST receives an unknown outcome, the original Owner control previously kept its idempotency key/payload only in React memory. Reloading or navigating away could lose the exact retry request. This is a recovery UX risk even though SQL348 rejects a second refund.

- `web/restaurant-recorded-refund-retry.ts` now stores the exact original **request key plus method/amount/reason/reference** in browser **sessionStorage**, scoped to the exact Shop+Invoice. The saved request is read only after strict structure, total and idempotency-key validation.
- `web/RestaurantRecordedRefundControls.tsx` persists the original request **before** the network POST, reuses precisely the same saved request on remount, freezes mutation inputs during retry, and removes the saved request only after a verified original GL Refund receipt. Storage failure, corrupt state or changed original amount fails closed; it never silently substitutes a new money request.
- `tests/restaurant-recorded-refund-retry.test.ts` contains **seven new regression cases** covering same-key recovery, duplicate/new-key refusal, tenant/invoice isolation, amount drift, corrupt/tampered content, storage denial and successful per-invoice clear.
- Prior review commits also aligned Owner readiness with SQL348's max **50 original payments** and added the 50/51 boundary test; original payment-custody blocker now has a Bengali UI message.

**QA qualification:** GitHub commits and source contents verified; the seven new cases and the updated React control have **NOT** passed an authorized pcare TypeScript/Browser run. Browser sessionStorage is per-tab; if the tab/session is lost before final receipt confirmation, the Owner must reconcile the original Invoice/Refund/GL source rather than assume settlement or create new money movement. This UI still performs **recorded-only** accounting: no cash/bank/mobile transfer, no raw ingredient stock restoration.

**Current release HOLD (2026-12-15):** `$pos` connector returned `/data/pos` but opening the POS Git repository timed out; approved local REST-09 QA NOT RUN. Historical `pcare` identity must be verified against the Owner's PKR server; no Desktop Commander fallback. Branch diverged from Main; reconcile without force-merge/rebase or overwriting A00's independent changes. Current SQL348 and ingredient authority remain default OFF. Need affected pcare TypeScript+test+HTTP/Browser, authenticated two-shop concurrent first-post/replay/refund-vs-void, canonical `/bills` checkout and separated Void/settlement policy, and protected release smoke before final Main/Production.

## REST-09P — connector-backed actual host policy result (2026-12-15)

Connected `$pos` CodexPro successfully returned the default workspace `/data/pos`, listed the `rest09-qa` disposable source fixtures and opened `/data/pos/ozzyl-billing-saas` for metadata. That repository checkout was `task/a00-erp-orchestrator-20261211`, **718 commits behind origin/main**, and was not the REST-09 PR #156 exact source. Pos's tool session cannot reliably reuse the opened workspace identity for later read commands, so listing/inspection was performed under the verified `/data/pos` parent path; no shared or production checkout was edited.

**Actual guard execution (not inferred):** Via `Pos.bash` with `cwd=ozzyl-billing-saas`, ran `node scripts/require-local-qa-host.mjs`; returned **exit code 2**, stderr `LOCAL_ONLY_QA_HOST_REQUIRED: refusing hosted/remote QA on CI`. The guard checks CI runner variables and accepts the explicit local-CI exception only when the actual machine hostname is `pcare`. We did not clear the CI variable, spoof hostname, run hosted tests or weaken the file. As the connector environment is **not accepted by the project's host policy**, no new release test PASS can be claimed. The Owner's connector-only access preference remains documented; access transport is distinct from approved QA execution provenance.

Source-only follow-up `da58911916e77535558a826d51b0e8ffdee57ba6`: if a verified Refund receipt was returned but the parent `onRecorded` refresh callback throws, the Owner UI now retains success and shows an explicit refresh failure rather than suggesting an unknown-commit money retry. **Not executed on approved QA host.** Existing SQL348 recorded-only / no raw stock restoration invariants and dual switches default OFF are unchanged.

**Current state:** PR #156 remains **Draft / unmerged**; exact-source PG18, authenticated two-shop HTTP, Browser, concurrent replay, refund/void and settlement protection have **not been released**. Do not deploy/enable until an approved local execution environment passes the host guard and the affected financial acceptance suite; do not repurpose the stale local checkout or treat existing disposable fixtures as equivalent to full exact-source acceptance.

## REST-09Q — pcare source-only targeted unit acceptance via $pos (2026-12-15)

**Local host-policy resolution, exact evidence.** Using only the connected `$pos` connector, `node -p "require('os').hostname()"` executed on the project machine and returned **`pcare`** (exit 0). The `$pos` subprocess environment inherits `CI`, so invoking `node scripts/require-local-qa-host.mjs` without the explicit local mode returned **exit 2**. The existing unmodified script verifies `hostname()==='pcare'` on Linux and permits the documented local-CI contract. Therefore `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare node scripts/require-local-qa-host.mjs` returned **exit 0**. No hostname spoof, disabled check, hosted CI run or permission modification was involved. Main `AGENTS.md` records this policy at `054b40968b624635edb62f45617003d399f314fb`; PR branch copy reconciled.

**Isolated, exact GitHub-source-only QA directory** on pcare: `/data/pos/rest09-qa/pr156-20261215/`. The following exact PR #156 source blobs were copied through GitHub fetch + `Pos.write` without editing the stale A00 repository or production data:

- `web/restaurant-recorded-refund-retry.ts`: git blob `fb17629716308248be07089e45f22b7e7000d54f`
- `tests/restaurant-recorded-refund-retry.test.ts`: `ffbdd8267d120ccea68ae81bff4e0ee49d2e7695`
- `src/restaurant-refund-readiness.ts`: `57df03686732cb5740ed2d5a69965eae3dbce7d2`
- `tests/restaurant-refund-readiness.test.ts`: `452cd8c4cc4ff8b164ade1e2309917adc7823a37`
- `src/restaurant-prepared-recorded-refund.ts`: `5204ad22f17aef8ba919f1b9ef3731401570d210`
- `tests/restaurant-prepared-recorded-refund.test.ts`: `12dced963004acb51c42d88b6ffc452e34169a29`

This is a **source-only test overlay**, not a checked-out exact PR worktree. Test-only JS import shims resolve `.js` paths to the exact TS sources; mock `db.js`, `auth.js` and `restaurant-ticket-repository.js` satisfy the pure/readiness and mocked-transaction unit suites. Those test stubs are not compiled/published or in the GitHub PR and cannot establish real database correctness.

**Actual successful commands (working directory `/data/pos/rest09-qa/pr156-20261215`; Node v22.23.2):**
1. `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare node --experimental-transform-types --test tests/restaurant-recorded-refund-retry.test.ts tests/restaurant-refund-readiness.test.ts` → **17/17 PASS**, exit 0. This includes the 7 new browser-session same-key retry tests and SQL348 50/51 source preview bound.
2. `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare node --experimental-transform-types --test tests/restaurant-prepared-recorded-refund.test.ts` → **5/5 PASS**, exit 0. This covers HTTP flag OFF, SQL-function-only call shape, exact same-key replay, GL/nonrestock receipt validation and SQL conflict mapping through a fake transaction.
3. **Total newly executed targeted unit tests = 22/22 PASS**, 0 failures. Experimental Node type-transform warning expected; not a TypeScript project typecheck.

**Not run / release HOLD:** `tsx` dependency unavailable in the stale repository, `tsc` executable missing, no fresh whole-repository TypeScript/React Browser build or real authenticated HTTP request, no current exact-PR PostgreSQL 18 transaction/concurrency/tenant RLS or refund-vs-void acceptance. Historical SQL348 isolated PostgreSQL acceptance documented earlier is not a new full source release. Refund is recorded-only, with no external funds transfer or raw ingredient restoration. Candidate remains diverged from Main, and no guarded Main merge or Production deployment occurred. Do not mark REST-09 DONE/LIVE based solely on these 22 pure/mocked unit checks.

## REST-09R — historical SQL exact-source parity reverified on pcare (2026-12-15)

Using only `$pos` local execution on actual `pcare` with the script's approved local-CI flags, ran the **read-only hash check**:

`env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare node rest09-qa/scripts/rest09-source-parity-qa.mjs rest09-qa/expected-sql-blobs.json ozzyl-billing-saas/sql rest09-qa/full-sql`

Actual exit **0**: `REST09_SQL_SOURCE_PARITY_PASS 334/334`; expected 334, matching 334, bytes 4,387,582, mismatches empty. Its expected historical PR source ref is `0c7cfac3758c5a42795fdf92c7183e37d25e0b7c`. Independently fetched the GitHub blobs for SQL343–SQL348 and `src/migration-manifest.ts` at both that reference and the *current* PR #156 branch; all **seven of seven** hashes match. Therefore the prior isolated PG18 schema/SQL348 financial acceptance from unchanged exact SQL can be reused under risk-based QA rules. **This check was read-only; it is NOT a fresh Docker/PG migration apply or authenticated HTTP acceptance.**

**Combined fresh targeted source-only evidence:** 22/22 isolated pure/mock Refund tests PASS, 334/334 SQL immutable blob parity PASS, and the unchanged local QA host guard PASS. Still required for actual release: exact integrated Main build, Owner/Cashier authorized real HTTP and UI/Browser flow, verified tenant/RLS+concurrent first-commit/replay/refund-vs-void, source-linked settlement policy, safe migration/release smoke. Pending source changes/default-OFF financial flags are not live. `tsx` and `tsc` unavailable in current historic checkout. No branch-force update, Main merge or Production deploy performed.

## REST-09S — prevent reused Owner Refund form from charging the wrong Invoice (2026-12-15)

**New source risk identified:** A React Owner recorded-refund control can remain mounted while the parent changes `shopId`, `invoiceId` or `originalTotalMinor`. The old pending `useRef` request key and prior response state could then be retained and inadvertently submitted/displayed for the new invoice. No amount or tenant identity may be inferred from an existing mounted money-action form.

**Code and regression changes on PR #156:** `web/restaurant-recorded-refund-retry.ts` now provides `sameRecordedRefundSource` with strict Shop/Invoice/Amount identity equality (`8b0eb7d6d8be1988c8f699d660039f0762f51850`). `web/RestaurantRecordedRefundControls.tsx` pins source props at first mount and refuses further submission, input changes, old receipt display or retry messaging if those props change (`e5f95a07035600efd3b32fc39219b7e8e1ccb3e8`). The Owner sees a fail-closed Bengali warning to reopen/verify the new Invoice; no stock, cash, SQL or backend writer source changed. Regression `tests/restaurant-recorded-refund-retry.test.ts` now covers identical source acceptance, same-amount different Invoice denial, cross-shop denial and original amount drift denial (`c64f1dd825101651446abcb885aa8fdd36dca1cc`).

**Actual pcare focused source tests:** Exact current GitHub TS source files were re-copied using `$pos` with overwrite SHA preconditions to isolated `/data/pos/rest09-qa/pr156-20261215`. `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare node --experimental-transform-types --test tests/restaurant-recorded-refund-retry.test.ts tests/restaurant-refund-readiness.test.ts tests/restaurant-prepared-recorded-refund.test.ts` returned **exit 0, 25/25 PASS, 0 failures** (prior 22 plus 3 new test cases). This is a source-only, test-stubbed/mock transaction run on verified pcare, **not** a React Browser interactive test, real authenticated Fastify request or latest full TypeScript build.

**Release decision still HOLD:** Main integration diverged, current hosted/QA checkout lacks `tsc` and React dependencies, and authenticated HTTP/Browser/financial concurrency and real deployment smoke are pending. SQL343–348 and Manifest remain byte-identical to previous isolated PG18 accepted sources (334/334 read-only parity), but no claim of new end-to-end PostgreSQL evidence is made. Keep SQL/HTTP Refund authority default OFF and do not restock cooked raw ingredients from a recorded refund.

## REST-09T — Actual full PostgreSQL 18 SQL348 integration/negative QA on pcare (2026-12-15)

**Host and source:** $pos connector, actual `pcare` Linux host; approved local-CI invocation `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare`, no guard modification. The **source-matched** runner `rest09-qa/scripts/rest09-full-pg18-migrations-qa.mjs` was inspected against PR #156 `scripts/rest09-full-pg18-migrations-qa.mjs` and found exactly equal (Git blob `8786a15909c2b670f30f013fa0dcf39e18e80d17`). The **candidate** `rest09-qa/pr156-20261215/src/migration-manifest.ts` matches PR Git blob `091ac6b1ab42259affb1366d0ef25bdadc03e8e1`. Historical SQL from `/data/pos/ozzyl-billing-saas/sql`, forward SQL from `/data/pos/rest09-qa/full-sql`; prior local read-only exact SHA1 parity **334/334**, and SQL343–348 + manifest match current PR. Every Docker run uses `postgres:18-alpine`, `--rm --network none`, unique container name, disposable roles/shops, and no Production DATABASE_URL or host volumes.

**Six actual independent local runs, all exit 0** (each repeated a clean 334-migration apply in its own disposable Docker PostgreSQL18; counts are not additive unique migration coverage):

| Scenario (cwd `/data/pos/rest09-qa`) | Actual result | Scope |
| --- | --- | --- |
| `node scripts/rest09-full-pg18-migrations-qa.mjs ../ozzyl-billing-saas/sql full-sql pr156-20261215/src/migration-manifest.ts` | **334/334 migration PASS** | DB ledger recorded 334; 10 forced-RLS tables; restricted Refund role permissions. |
| Same command + `sql/rest09-full-sold-refund-acceptance.sql` | **PASS** | Authenticated original SQL source, preparation COGS, original Invoice+Payment GL, first recorded Refund, exact same-key replay, different-key rejection, legacy Retail G16 guard, 0 raw stock restoration. |
| Same command + `sql/rest09-refund-tenant-safety.sql` | **PASS** | Above authentic Refund scenario plus cross-tenant principal denied and app-role direct receipt INSERT denied. This negative scenario does not constitute a two-live-shop HTTP test. |
| Same command + `sql/rest09-refund-authority-off-rehearsal.sql` | **PASS** | Real preparation, exact replay, waste, invalid GL mapping atomic rollback, SQL348 refund authority default-OFF rejection; 0 refund/receipt/journal writes and no app/poster unsafe DML. |
| Same command + `sql/rest09-refund-missing-gl-test.sql` | **PASS** | Missing original Payment GL makes recorded Refund fail and fully rolls back Invoice/Refund/GL/Stock. |
| Same command + `sql/rest09-refund-cost-acceptance.sql` | **PASS** | Original COGS and report value after recorded-only refund; GL/Stock parity remains consistent. |

The full command for every run is prefixed with the authorized `env OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare`. Script was first attempted with a **stale** `rest09-qa/branch/src/migration-manifest.ts`, which failed immediately with `Unexpected or incomplete REST09 manifest` **before Docker creation**; this was corrected by fetching the exact current PR manifest, not by modifying the migration or bypassing its checker. The six listed runs succeeded with the correct candidate manifest, and the initial stale-manifest preflight is not counted as a PASS.

**Qualifiers:** These are authentic PostgreSQL18 SQL/role/rollback scenarios, not Fastify HTTP requests, React Browser interactions, a complete two-tenant concurrent HTTP matrix, or actual Bank/Cash payouts. Per-project TypeScript/tsx tooling is absent in inspected checkouts; no current full TypeScript build verification. Production schema/runtime/flags were NOT touched. **SQL343–348 remain non-live default-off features**. PR #156 continues Draft/unmerged until a reviewed current-Main build, authenticated Owner/Cashier HTTP, Browser and actual release smoke can be completed. Reuse these exact-source PostgreSQL tests rather than repeating them merely to increase counts.

## REST-09U — isolated current-PR React source compile, strict typecheck and interactive DOM QA (2026-12-15)

**Local source**: On verified `pcare` via the sole `$pos` connector, fetched the current PR #156 files into isolated `/data/pos/rest09-qa/pr156-20261215/web` without editing the unrelated stale A00 checkout. GitHub blob provenance:
- `RestaurantRecordedRefundControls.tsx` `3685cd21a62872686fd9bdcd54a887297c06c10b`
- `RestaurantRefundReadinessPanel.tsx` `c44d27aff43eaf479ac2fe868aa9f222cb1b5e87`
- `RestaurantPreparedControls.tsx` `914d2e23a670c6626f3ed39326145b2e8698eca8`
- `RestaurantFoodCostReportPanel.tsx` `f1c549940161057c0c5d4d00aeeceaf86a95bf9b`
- `RestaurantTicketPanel.tsx` `09e507575d07071bdd3f294ed559bec6dbcb84ed`
- `RestaurantWorkspace.tsx` `474a545095ea6e5ed356d93163b59816cc3d47f9`.
The exact current helper `web/restaurant-recorded-refund-retry.ts` was already copied by GitHub blob SHA. Local QA dependencies `react`, `react-dom`, `jsdom`, `esbuild`, `typescript` and React type declarations were installed **only in this disposable QA folder**, not the POS application package/lockfile.

**Actual local checks, exit code 0:**
1. `npx --no-install esbuild web/RestaurantRecordedRefundControls.tsx web/RestaurantRefundReadinessPanel.tsx web/RestaurantPreparedControls.tsx web/RestaurantFoodCostReportPanel.tsx web/RestaurantTicketPanel.tsx web/RestaurantWorkspace.tsx --outdir=qa-render-check --outbase=web --format=esm --target=es2022 --jsx=automatic` → **6/6 TSX transpilation PASS**. No external import resolution or full app bundling claimed.
2. `npx --no-install tsc --noEmit --strict --jsx react-jsx --moduleResolution bundler --module esnext --target es2022 --lib dom,es2022 --skipLibCheck --esModuleInterop web/RestaurantRefundReadinessPanel.tsx web/RestaurantRecordedRefundControls.tsx web/RestaurantFoodCostReportPanel.tsx web/restaurant-recorded-refund-retry.ts` → **strict TypeScript PASS**, exit 0. This covers the linked Owner Refund/Readiness/Cost module slice, not the full project.
3. `npx --no-install esbuild web/RestaurantRecordedRefundControls.tsx web/RestaurantRefundReadinessPanel.tsx --bundle --packages=external --platform=node --format=esm --jsx=automatic --outdir=qa-browser-build --outbase=web` → **two UI entrypoints bundle PASS**.
4. Isolated ReactDOM/JSdom test `node --test rest09-owner-refund-dom-qa.test.mjs` → **3/3 PASS**: mounted Shop/Invoice source change blocks stale money action; same-key saved retry uses original payload/ID, verified receipt persists despite a parent refresh callback exception; corrupt session state blocks POST. HTTP fetch was mocked and no real bank movement or merchant data involved. Test harness first failed because Node 22 makes `globalThis.navigator` read-only; fixing only the QA harness resolved this (final 3/3 PASS). This was not a production source error.

**Runtime/release qualification:** These are self-contained React DOM checks, **not Chromium/Playwright against current authenticated Fastify**, and independent strict source-slice typecheck, **not** the complete Main/PR merged app. Previous 25/25 pcare pure/mocked Refund unit tests and six actual full-PG18/finance/tenant/rollback runs remain valid. Still unverified: current merged Main whole-app `npm run build`, authenticated Owner/Cashier browser/HTTP, realistic two-tenant concurrent HTTP Refund-vs-Void and protected live rollout. Current PR remains Draft/Unmerged; independent HTTP/SQL writers must remain default OFF until appropriate release validation.
