# Agent 2 — Source-first electronics / warranty / exchange / EMI reconciliation

**Date:** 2026-11-23  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Canonical baseline:** `origin/integration/a00-final-complete-20261122@4bc3a5cfc1c6bab08db1870962e630827858719f`  
**Latest fetched main:** `origin/main@24c48d494febcead61702c797c086e1fa6accb2c`  
**Isolated agent branch:** `task/agent2-active-warranty-exchange-emi-20261123`  
**Ownership:** Agent 2: exact warranty/serial eligibility, EMI compatibility and tests; Agent 1: G16 physical/canonical stock; Agent 3: G10 finance/payment/refund/drawer; A00: integration, schema admission, main and deployment.

## 1. Mandatory source reconciliation completed

- Fetched `origin`; reviewed `AGENTS.md`, `README.md`, engineering/architecture/tenancy, GitHub-first and shared-Web/Android rules, the Master Completion Tracker, `A00-DIVERGENT-BRANCH-RECONCILIATION-20261123-BN.md`, and Agent B / Agent 1 / Agent 3 handoffs.
- Verified with `git merge-base --is-ancestor` that `origin/task/final-agent-b-serial-warranty-20261122@579752ee`, `origin/task/agent-b-serial-physical-custody-20261121`, and `origin/task/agent-b-g16-serial-custody-20261120` are **all ancestors** of the current A00 integration. Their existing equivalent implementation must **not** be cherry-picked, remerged or rebuilt.
- The latest Agent B branch has **zero** unique commits touching `src/commerce` or `src/showroom-emi-repository.ts` compared with A00. The ACTIVE read-only preflight originated in `1d364abe` and is already in A00.
- Existing divergence review classifies historical Agent A mixed-pack / Agent D remote-origin variants as semantic-verification or superseded candidates, **not** automatic new source. No historical SQL was copied.
- Reviewed `src/commerce/`, warranty and electronics-serial services, G16 tracked sale/return authorities, original finance and EMI repositories, shared React, `sql/candidates/`, source tests and the Capacitor native adapter. No duplicate route/table/ledger/invoice/EMI app was added.

## 2. Existing implementation reuse map

| Capability | Existing authoritative source and function | Source/evidence anchor |
| --- | --- | --- |
| ACTIVE owner/claim/original delivered serial and exact replacement advisory | `src/commerce/exchange-g16-warranty-preflight.ts#readG16WarrantyReplacementPreflightTx`; route in `src/warranty-routes.ts` | Agent B `1d364abe`, integrated A00 `4bc3a5cf`; previous 105-candidate PG/HTTP preflight 18/18 |
| Legacy same-transaction atomic exchange and receipt recovery | `src/commerce/exchange-atomic-workflow.ts#executeAtomicExchangeInTx`, `src/commerce/exchange-canonical-writer-ports.ts#createCanonicalExchangeWriterPorts`, `src/commerce/exchange-routes.ts` | Agent B `579752ee` ancestor; previous legacy disposable PG18 58/58; **NOT ACTIVE** |
| Original serialized sale/return/warranty custody | `src/electronics-serial-domain.ts`, `src/electronics-serial-canonical.ts`, `src/order-partial-return-repository.ts#returnPartialTrackedOrder` | Agent B custody branches already integrated; ACTIVE G16 special writer still explicitly fences warranty replacement |
| G16 original location stock, sale and partial-return authority | `src/branch/g16-immediate-sale.ts#prepareG16ImmediateFinanceSourceTx`, `src/branch/g16-tracked-order.ts`, `src/order-stock-engine.ts` | Agent 1 integrated `78c01e11`; physical cutover/combined ACTIVE exchange not certified |
| Canonical refund/collection and noncash allocation | `src/order-delivery-repository.ts`, `src/branch/g16-finance-*`, `src/commerce/exchange-canonical-writer-ports.ts`, QA-only `sql/candidates/102_g10_non_cash_exchange_allocation.sql` / `103_g10_physical_cash_split_evidence.sql` | Agent 3 `fb7e9cd6`; active G16 exchange settlement missing |
| Original EMI schedule/revision, collections and money history | `src/showroom-emi-repository.ts`, `src/showroom-emi-routes.ts`, `src/showroom-emi-customer-read.ts` | Agent B `579752ee`; signed corrections and owner reschedule integrated |
| Shared responsive customer/owner presentation | `web/commerce/G10ExchangeWorkspace.tsx`, `web/ShowroomEmiDashboard.tsx`, `web/showroom-emi-api.ts`, `web/commerce/g10-exchange-client.ts` | Chromium 390px 6/6 previous handoff; no native app rewrite |
| Android camera/receipt adapter | `android/app/src/main/java/com/ozzyl/billing/OzzylNativeScannerPlugin.java` and existing shared Vite/Capacitor shell | Existing integration; actual physical Android scanner, printing and signed APK not accepted |

## 3. Requirement-by-requirement classification

Status vocabulary: `ALREADY_IMPLEMENTED_AND_INTEGRATED`, `IMPLEMENTED_BUT_QA_PENDING`, `PARTIALLY_IMPLEMENTED`, `GENUINELY_MISSING`, `SUPERSEDED_BY_NEWER_IMPLEMENTATION`, `EXTERNAL_ACCEPTANCE_BLOCKED`.

| Assignment | Classification | Actual source status / missing behavior |
| --- | --- | --- |
| 1. ACTIVE approved warranty replacement posting | `GENUINELY_MISSING` | `exchange-canonical-writer-ports.ts:105` rejects G16 ACTIVE; `order-partial-return-repository.ts:55` refuses ACTIVE claim writer. Never delete either guard as a shortcut. |
| 2. Original sale/approval/serial/warranty eligibility | `PARTIALLY_IMPLEMENTED` | ACTIVE owner GET preflight exists; POST must recheck identical evidence under original physical+money transaction locks. |
| 3. Original serial handback | `PARTIALLY_IMPLEMENTED` | Legacy `quarantineReturnedSerials` and G16 special return exist, but **not** one committed ACTIVE approved warranty exchange. |
| 4. Exact replacement serial allocation | `PARTIALLY_IMPLEMENTED` | Original sale/serial allocation exists; needs joint ACTIVE G16 source-location and original invoice checkout. |
| 5. Equal-value exchange | `PARTIALLY_IMPLEMENTED` | Legacy original G10 single transaction proved; ACTIVE G16 case genuinely missing. |
| 6. Upgrade extra collection | `PARTIALLY_IMPLEMENTED` | Legacy actual canonical payment exists; ACTIVE branch payment, drawer and original G16 stock not composed. |
| 7. Downgrade refund or credit | `PARTIALLY_IMPLEMENTED` | Legacy physical CASH split with actual evidence exists; ACTIVE G16 original payout and bounded noncash allocation missing. |
| 8. Exact partial and full serial return | `IMPLEMENTED_BUT_QA_PENDING` | G16 canonical original return paths and serial event checks are present; special mixed/claim/exchange and final cross-module negative acceptance pending. |
| 9. GRN, unit, pack, location, warranty provenance | `IMPLEMENTED_BUT_QA_PENDING` | Original immutable snapshots and physical serial membership exist, but no complete combined ACTIVE exchange provenance proof. |
| 10. Duplicate/competing claims | `PARTIALLY_IMPLEMENTED` | Legacy locks and replay guard exist; ACTIVE claim+stock+finance one-commit concurrency not tested or implemented. |
| 11. Original G16 physical/Agent 1 writer | `GENUINELY_MISSING` | Transactional ACTIVE exchange adapter with original G16 stock/custody and certified exact source/destination not present. Agent 1 owns writer integration. |
| 12. Original Agent 3 financial writer | `GENUINELY_MISSING` | Original external cash and internal credit must settle together with both physical legs; no second financial authority. |
| 13. Internal credit vs external cash | `ALREADY_IMPLEMENTED_AND_INTEGRATED` | Legacy G10 and EMI owner read distinguish money; **separate ACTIVE posting capability** remains missing under rows 1, 11, 12. |
| 14. Linked old/replacement invoice | `PARTIALLY_IMPLEMENTED` | Legacy immutable `g10_exchange_allocations` and receipt proof exist. ACTIVE G16 link requires original commit. |
| 15. EMI due/future schedule after exchange/return | `PARTIALLY_IMPLEMENTED` | Existing `readEmiPlan`, `rescheduleEmiPlan`, canonical return/financial read, REVIEW_REQUIRED; **cross-invoice ACTIVE exchange receivable/schedule reconciliation** missing. Do not invent principal or auto-move payment. |
| 16. Immutable installment/payment history | `ALREADY_IMPLEMENTED_AND_INTEGRATED` | Original EMI event/revision/payment history exists. ACTIVE exchange must preserve it. |
| 17. Customer receipt, statement, digital invoice | `PARTIALLY_IMPLEMENTED` | Original receipt and EMI fresh statement exist; replacement ACTIVE invoice/statement linkage and historical digital proof pending. |
| 18. Responsive Web/Android | `EXTERNAL_ACCEPTANCE_BLOCKED` | Shared UI exists with previous Chromium QA; real physical Android camera/BT/USB and signed app acceptance not recorded. |

**Older alternate serial/pack implementations:** historical claims that divergent source is missing are `SUPERSEDED_BY_NEWER_IMPLEMENTATION` or require semantic proof as documented in A00 Divergent Branch Reconciliation; zero older divergent source is being remerged here.

## 4. Verified delta (not ACTIVE posting)

The existing `readG16WarrantyReplacementPreflightTx` used a blanket `invoice_order_partial_return_lines` check for **any return on the original invoice line**. This wrongly disqualifies a still-delivered approved serial if a *different* serial from that same line was previously returned.

Scoped correction only in `src/commerce/exchange-g16-warranty-preflight.ts`:
1. Deny a historical `RETURNED` electronics serial event for the **exact unit**, regardless of mutable current state.
2. Deny a competing OPEN/IN_REPAIR/REPLACEMENT_APPROVED claim for that exact unit.
3. Preserve full-line return denial, owner/session/branch/location, entitlement, separate serial selection, zero writes and `postingAllowed:false`.
4. Do **not** touch the original post/return/finance guards or expose a new POST.

Focused new test: `tests/g16-warranty-exact-unit-preflight.test.ts`. It checks exact-unit vs unrelated return semantics and denies wrong branch, missing claim and unavailable replacement. This is a **mock-transaction SQL contract test**, not real PG18 authorization or physical posting evidence.

## 5. Test evidence at this checkpoint

| Check | Result | Limitation |
| --- | --- | --- |
| `node --import tsx --test tests/g16-warranty-exact-unit-preflight.test.ts tests/g10-web-android-client.test.ts tests/showroom-emi-signed-correction.test.ts` | **23/23 PASS**, 0 failed (continuation) | Source-focused/transport contract only; not real DB |
| `npm run typecheck` | **INCOMPLETE** (retried) | Executor forcibly sent SIGTERM at its default 30-second command limit; do not claim pass or fail as a compile result |
| `npm run build` | **INCOMPLETE** | Same 30-second command limit before build output |
| PG18 original ACTIVE post/HTTP/concurrency/rollback | **NOT RUN / NO COMPLETION CLAIM** | No integrated Agent 1 + Agent 3 transactional ACTIVE writer to certify; never prove via mock |
| Chromium changed path | **NOT RUN** | No UI edit in this delta; previous mocked 390px Agent B 6/6 is ancestor evidence, not final-SHA regression |
| Android emulator / physical scanner / signed APK / BT cut | **NOT RUN / EXTERNAL HOLD** | Device and release artifact acceptance not available |

No production SQL, feature flag, backup, provider, customer data, deployment or `main` has been modified by this task.

## 6. Mandatory cross-agent atomic transaction contract and handoff

A00 should coordinate an **owned, single protected original PostgreSQL transaction** with Agents 1 and 3, not assign overlapping implementation of existing writer files to Agent 2.

Required lock/recheck and receipts, in order:
1. Authenticate owner, current G16 principal, active source location/branch and complete original invoice + EMI evidence; lock original invoice first.
2. Lock original delivered serial, claim status/approval and precise warranty coverage; reject any competing claim/replacement; preserve original GRN/unit/pack/location/warranty lineage.
3. Lock exact new serial and saleable physical balance **under Agent 1's canonical G16 writer**, including branch and pack-specific authority.
4. Commit original inspected nonstock handback/return, original cash/noncash return, exact new sale/invoice/serial delivery through original writers in the **same** PoolClient. No generic direct stock or money DML.
5. Ask Agent 3's original money writer to allocate only verified `EXCHANGE_CREDIT`; execute *actual* extra collection or owner-attested cash refund with canonical drawer evidence. No provider-equivalence or synthetic bank transfer.
6. Link original and replacement invoice/refund/payment IDs, resolve the one approved claim with immutable event; reconcile the original EMI receivable, prior collections and replacement terms without silently transferring old payments. If a safe signed schedule cannot be represented, fail closed / explicit owner decision; never generate false due dates.
7. Enforce one idempotency key, one allocation uniqueness, immutable original audit. Crash/failpoint at **each** physical/money/EMI phase must roll back every leg; exact same-key replay must prove committed canonical receipt.

**Required final evidence:** fresh disposable PostgreSQL 18 + authenticated Fastify owner/cashier/wrong tenant/branch; real original GRN→two serial sale→approved claim→return→replacement→external delta→EMI; full/equal/upgrade/downgrade, partial competing return, concurrent different-key races, lost response replay, rollback after each stage, exact stock + money + invoice + immutable timeline conservation; Chrome desktop/390px and emulator + actual merchant hardware acceptance. No broad 110-candidate SQL admission until A00 migration owner approves forward-only migration numbers and recovery.

## 7. Release and integration decision

- **ACTIVE G16 exchange = BLOCKED** until complete original physical + financial + EMI transaction genuinely commits and reconciles. Advisory GET and legacy G10 POST do not satisfy this.
- Current delta is an isolated source-correction **candidate** only. A00 alone reviews/merges into canonical A00; **no main merge and no deployment** here.
- A00 must update the Master Tracker with exact submitted task tip SHA and independent QA, after branch push. No V2 deferral of the already-started exchange or other ongoing V1 functions.

## 8. Agent 2 continuation — original EMI exposure and canonical serial validation

- Re-fetched remote `main`, canonical A00 and relevant task branches on 2026-11-23. A00 remains `4bc3a5cf`; latest `main` remains `24c48d49`. Agent 1 and Agent 3 have newer **unintegrated task-only** source changes; no stock or finance writer was copied or altered here.
- `readG16WarrantyReplacementPreflightTx` now uses the existing `normalizeSerialNumber` parser, rejecting control-character and invalid serial input rather than trusting a trim/uppercase ad hoc normalization.
- Added **read-only** `readG16WarrantyOriginalEmiReviewTx` in the existing ACTIVE preflight module. It checks whether the original EMI schema exists, retrieves at most two ACTIVE plans **scoped by shop and original invoice**, detects duplicate active agreements, then uses `readEmiPlan` for the original canonical invoice receivable and signed installment schedule. Results include `originalEmi.schemaReady`, `activePlanId`, `effectiveStatus`, string `remainingDueMinor` and `ownerReconciliationRequired`.
- `schemaReady:false` is explicit **unknown/unavailable**, never a false claim of no EMI. Any ACTIVE plan (even settled) sets `ownerReconciliationRequired:true` because original invoice returns and revised receivable may affect original signed schedule/history. An absent active plan on an installed schema is distinguished from absent schema.
- The result is **advisory only**: no payment transfer, refund, stock handback, EMI mutation, new HTTP POST, schema, migration or flag. `postingAllowed:false` is preserved and no G16 ACTIVE writer guard was weakened. The transaction owner must recheck under locks before any eventual POST.
- Added four focused negative/positive tests: canonical EMI due exposure; missing-schema unknown; duplicate ACTIVE plans; invalid serial control characters. Targeted relevant suites **23/23 PASS**. Typecheck retried, but executor killed it at its fixed default 30 s; cannot claim PASS. No real authenticated PG18 ACTIVE posting, Android hardware, main merge or live deploy.
- **Handoff:** Agent 1 original G16 serial+location writer and Agent 3 original finance/cash/credit writer must be integrated by A00 in the same original transaction. Agent 2's EMI read must never be substituted for the owner-signed actual cross-invoice EMI settlement. Final ACTIVE status remains **BLOCKED**.

## 9. Agent 2 implementation continuation: original exchange / cross-invoice EMI

**Original authorities reused.** src/commerce/exchange-emi-settlement.ts adds reconcileExchangeEmiInTx, called from the existing src/commerce/exchange-atomic-workflow.ts after the original return, replacement, payment and refund writer receipts but before original transaction commit and original idempotency receipt. It uses the exact same PoolClient and original invoice/EMI plan writers; no second invoice, payment, refund, stock, wallet, credit or EMI ledger is introduced.

- The original G10 allocation must JOIN its original inspected return, noncash EXCHANGE_CREDIT refund, replacement EXCHANGE_CREDIT payment, matched shop/actor/invoice and exact nonnegative integer amounts. Mismatched source and competing plan fail closed.
- An original ACTIVE EMI with zero post-return due is cancelled through the original immutable EMI writer. Positive remaining original due requires an explicit owner-signed revision; remaining replacement due after an original active EMI requires an explicit new owner-approved agreement. A fresh replacement EMI uses the existing shop INSTALLMENTS capability, not a global deployment flag alone.
- Complete original physical return and refund cannot fabricate historical installment paid flags, overdue days or customer due. Original timeline stays immutable. The exchange idempotency digest now includes exact signed EMI terms; same-key altered terms must reject without a second posting.
- Original shared React/Capacitor G10ExchangeWorkspace shows original ACTIVE claim EMI due in the read-only preflight, offers separate owner-signed original/replacement installment terms in its existing form, and clears staged terms if product, serial, money or return selections change. G10 web client sends terms only in the original atomic POST payload; quote and UI have no independent payment authority.
- No numbered migration, manifest change, new public API route, feature activation, production/customer data, Android-native modification, main merge or deployment.

**Exact local QA result:**

| Verification | Result | What is actually proven |
| --- | --- | --- |
| Focused five-suite Node tests (G10 Web/Android client, atomic composer, G16 exact serial preflight, signed EMI, exchange EMI) | **41/41 PASS** | owner permission, no second exchange POST, signed terms, proper allocation verification, fail-closed unit tests and mock DB contracts |
| Real isolated PostgreSQL 18 EMI test suite | **12/12 PASS** | original scoped invoice/EMI SQL, immutable historical plan changes, old agreement partial-due revision and whole-return cancellation, forged credit, other-shop denial, failpoint rollback, RLS test fixtures |
| TypeScript full-project typecheck | **PASS** | full project |
| npm run build (Vite + bundled Fastify API) | **PASS** | full application source build; nonfatal pre-existing size/comment warnings |
| Headless Chrome 390px warranty-exchange UI | **PASS** | local mocked transport, read-only original EMI display, signed replacement term change invalidation, lost-response receipt-only recovery, zero ACTIVE posting |
| Actual Android device/camera/Bluetooth printer/signed APK | **NOT RUN / EXTERNAL HOLD** | real device acceptance absent |
| One true authenticated Fastify G16 ACTIVE serial handback + exchange + cash + EMI transaction | **BLOCKED / NOT CERTIFIED** | original G16 full physical and Agent 3 financial composition has not been jointly implemented or independently tested |

PostgreSQL 18 was a disposable dedicated local-only QA container named ozzyl-agent2-emi-qa-20261123 on 127.0.0.1:55492. The container used loopback-only trust authentication; app-role/RLS was exercised, but **password-authenticated Fastify end-to-end was not tested**. The source allocation in the test is a disposable original-schema mimic, NOT a production-approved schema or exchange writer. Stop/remove this QA container after verification.

**Exact outstanding dependencies, not DONE:** src/commerce/exchange-canonical-writer-ports.ts:105 still rejects ACTIVE G16 and src/order-partial-return-repository.ts:55 still rejects the ACTIVE warranty return; neither unsafe guard has been bypassed. Agent 1's original location/custody return and replacement serial sale must be composed with Agent 3's restricted original noncash/physical CASH settlement and invoice/cash-drawer/report authority in **one actual original restricted transaction**, then Agent 2's EMI reconciliation is to be called before commit. Require installed-schema and branch/owner/tenant/RLS proofs, real original GRN→sale→approved claim→exact return→new invoice/serial→money+EMI, equal/upgrade/downgrade, different-key concurrency, replays and failpoints, authenticated Fastify, Chrome and actual Android merchant device acceptance. No 110 unnumbered A00 SQL can be admitted by this agent. A00 alone reconciles/merges and controls release. **Full ACTIVE exchange remains BLOCKED; Version 1 remains HOLD under no-deferral rule.**

## 10. 2026-11-24 — Original immutable EMI receipt verification and genuine legacy G10 regression

**Source-first check:** Re-fetched remote main/A00 and latest branches. GitHub compare A00 → Agent 1 stock (6 commits) shows only G16 QA/custody source and one status report; Agent 3 finance branches add correction/finance-period/report source and candidates, not an admitted restricted original G16 exchange writer. Existing Active source still hard-fails in src/commerce/exchange-canonical-writer-ports.ts and src/order-partial-return-repository.ts. Do not claim G16 Active posting from a passing legacy G10 case. Current Agent 2 base was 1000f371.

**Unique implementation on the isolated Agent 2 branch:**

1. Added src/commerce/exchange-emi-receipt-proof.ts, called by the existing committed-only G10 reader. It checks shop + stored exchange actor + original return ID + replacement invoice ID + authoritative allocation ID and amount, and requires the **original EXCHANGE_ATOMIC_POSTED receipt audit** to match the idempotency response's new EMI proof. If a signed original/replacement EMI plan was changed, it also requires the original transaction's **EXCHANGE_EMI_RECONCILED** audit with exact plan IDs, remaining due, internal credit and no-external-transfer assertion. An earlier legitimate receipt without new EMI fields still remains readable. Erased, wrong-shop/actor, altered amount, forged plan ID, missing or altered audit now fail closed with G10_EMI_RECEIPT_AUDIT_MISMATCH; no new writer/money event.
2. Original G10/079 has no optional showroom EMI table. A missing table therefore permits **only unsigned legacy G10** after verifying the original financial settlement; a new signed EMI command fails G10_EMI_SCHEMA_UNAVAILABLE instead of silently falling back to an ordinary due. An installed EMI module remains required to read and mutate actual signed plans.
3. Initial **actual restricted PostgreSQL18** G10 test exposed SQL privilege denial caused by our new FOR SHARE OF a row-lock on immutable g10_exchange_allocations. The existing 079 role grants SELECT+INSERT, not UPDATE; FOR SHARE requires row-lock privileges. Removed **only that unnecessary lock**. Original invoice already holds FOR UPDATE, allocation has unique original invoice and dedicated restricted INSERT, and deferred original provenance triggers remain in force. Did **not** grant extra UPDATE privileges, rewrite the 079 SQL, weaken RLS or change the original stock/refund writer.
4. Augmented the existing real original G10/079 harness to remove and then forge the new EMI evidence inside a disposable idempotency cache and confirm both fail by the original read-only receipt path; restored the cached original receipt and verified the remaining genuine posting flows.

**Observed exact verification:**

| Gate | Result | Authority / limitation |
| --- | --- | --- |
| Six focused suites (original G10 composer, shared Web/Android client, G16 warranty preflight, signed EMI/correction, new EMI receipt proof) | **46/46 PASS** | source and isolated mock negative/positive |
| Standalone EMI PostgreSQL18 | **12/12 PASS** | original invoice/EMI writers, immutable revisions, original exchange EMI event+receipt audited in same SQL tx, rollback, actor and shop negatives; separate disposable local test, no real G16 physical |
| Original G10/079 real canonical PostgreSQL 18, dedicated restricted login + exact original writers + authenticated Fastify/Chrome | **PASS; 61 PASS check records** | Source harness scripts/agent06-g10-079-real-pg18.mjs, 87 registered baseline migrations, isolated unregistered 079/102/103 proposals, genuine payment/refund/stock/serial/claim/tenant/RLS/downgrade-cash reports/replay, new EMI cache tamper denial. No live production changes |
| Full npm run build (Vite + API) and TypeScript | **PASS** | Pre-existing bundler nonfatal warnings |
| Android physical merchant device and integrated ACTIVE G16 financed warranty/exchange | **NOT CERTIFIED** | Still V1 HOLD |

The real G10 harness provisions its own **password-authenticated, separate non-owner PostgreSQL18 restricted executor** with a disposable Docker database, uses actual canonical return/stock/refund/cash and original invoice/payment writers, then cleans up. This *proves legacy G10 compatibility and receipt integrity*, NOT that an ACTIVE G16 partially-paid original can yet exchange. In particular, existing G10 writer deliberately demands original paid==total, while original ACTIVE G16 warranty/serial return remains blocked: do **not** bypass these guards without exact source-and-destination G16 physical and Agent 3 finance composition. A00 alone merges, admits forward-only migrations, runs independent final-SHA/device acceptance and deploys. **ACTIVE G16 remains BLOCKED, V1 HOLD.**
