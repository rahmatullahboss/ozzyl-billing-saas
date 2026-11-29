# A00 — PostgreSQL 18 proposed #247 preserves original Pharmacy return after final #236 refund selector

**Date:** 2026-11-29. **Repository:** `rahmatullahboss/ozzyl-billing-saas`.
**Reviewed starting remote Main:** `5e42f9ee353a39eb68c119e91d8b1381dfb44c38`.
**Disposition:** verified new forward-only `sql/review/a00_pg247_pharmacy_original_return_after_refund_236_UNNUMBERED.sql` **REVIEW_ONLY / NOT_ADMITTED**. Existing 87 historical and all 145 proposed SQL files, their raw bytes/checksums and the canonical 232 manifest are **unchanged**. This candidate is for a potential new #247/total 233 after independent A2 review; it must NOT be silently included in live 232 migrations or independently considered approved.

## Real user-path failing original PostgreSQL18 regression

A6 had previously identified that `browser-tests/g16-pharmacy-whole-lot.spec.ts` is merely `page.route` API-mocked UI, not original Fastify. Actual existing source has a **real** Browser path: `scripts/agent4-pharmacy-real-browser-pg18-qa.ts` inside original `scripts/a00-g16-pharmacy-location-http-qa.ts`. A00 reused this source in `scripts/a00-232-pharmacy-real-react-qa.mjs` with a locally compiled `VITE_G16_BRANCH_UI_ENABLED=true` React build, 232 proposed migrations on disposable PG18, original owner browser cookie, real React Billing Counter → tracked order POST → handover → inspected medicine-batch return, and original SQL/COGS assertions.

The **first** run of the original checkout form failed to locate `select[aria-label="Sale location"]` because its build-time `VITE_G16_BRANCH_UI_ENABLED` had been omitted; the React page loaded a normal ordinary-billing screen with no G16 source panel. This was a **QA build configuration failure**, not a customer SQL result. The runner now compiles its own G16-enabled local React Fastify artifacts before browser test, ensuring repeatability without altering Production build flags.

With the corrected local build, the original authenticated React Billing form and handover posted successfully, but the final actual React inspected medicine customer return failed HTTP **409 `G16_PARTIAL_RETURN_RECEIPT_INVALID`**, failing at `agent4-pharmacy-real-browser-pg18-qa.ts:186` (expected 201). This is a genuine last-writer business regression, not a mock/browser deficiency. The original server route `src/order-partial-return-repository.ts` strictly requires both `originalSaleMovementId` and `originalBatchSaleEventId` for original Pharmacy receipt; the original UI actually sent them.

**Root cause:** proposed final #236 `sql/candidates/agent6_g16_manual_partial_refund_select_successor_UNNUMBERED.sql`, lines 145–160, replaced the entire `g16_apply_original_partial_return` function to add manual refund selector/G10 protection, but restored **`OR x->>'originalSaleMovementId' IS NOT NULL`** and an unconditional `OR EXISTS(pharmacy_product_controls)`, thereby deleting original Agent4's exact signed medicine receipt compatibility from `agent4_pharmacy_g16_customer_return_UNNUMBERED.sql`. This overwrote the earlier original per-batch Return stock-movement source fields and conservative original batch quarantine support.

## Scoped additive source repair — not an excluded SQL alternative

The new reviewed proposal is a precise `DO` function-body edit after **exact old final effective #236** via `pg_get_functiondef` (as in original reviewed Agent4 approach), with guards for `SECURITY DEFINER`, `ozzyl_g16_bill_poster` ownership, G10/manual refund and damaged Serial markers, original Pharmacy verifier/FK, non-inherited restricted `ozzyl_app`, and exact unique substring matches. A changed/unexpected #236 body aborts the whole migration transaction before any function modification.

It restores only:
1. **Original signed-batch receipt gate:** both exact original movement and batch SALE event, inspected `received>0`, restockable true and Pharmacy product. Missing, wrong-original, foreign line, over-return or uninspected source remain invalid. Non-Pharmacy cannot inject arbitrary batch IDs.
2. **Original Pharmacy custody:** permit inspected physical receipt if existing `pharmacy_g16_verify_customer_return()` is installed; permit unhanded reservation release only if original `pharmacy_g16_reservation_evidence` exists. Do not grant broader role access or allow unproven customer stock.
3. **Original physical stock recovery source:** reuses original Agent4 exact SALE movement/batch event join, same invoice line/location and delivered handover, remaining unsatisfied quantity, and `pharmacy_g16_hold_lot(...,'QUARANTINE')` conservative original batch quarantine. Inserts one RETURN into the original `stock_movements` with the two source FK columns; original `pharmacy_g16_verify_customer_return` validates. No parallel financial refund writer.
4. Preserve all other #236 manual refund payment selection, funded shift/G10, cross-location tenant and Serial mixed partition clauses. `CREATE OR REPLACE` retains existing function owner/ACL, no new `GRANT` or public API.

The original authentic fixture stages this proposal only under `A00_PG247_PHARMACY_RETURN_REPAIR_QA=YES`, must see `NODE_ENV=test`, existing exact 232 PG18 ledger in database `g16qa`, matching `A00_COMBINED_DISPOSABLE_QA`, real-browser flag, and verifies effective function owner `ozzyl_g16_bill_poster`, SECDEF true, `ozzyl_app` EXECUTE unchanged, original signed return and Serial guards present, ledger **still 232**. Temporary new proposal has **no migration row in the source or live database**.

## Original authenticated red→green and explicit scope

**Before patch, original 232 proposal:** real React screenshot-independent browser returns **409**, marker `G16_PARTIAL_RETURN_RECEIPT_INVALID` after already-successful original order POST and handover; source failure was reproduced twice. **After patch staged only in disposable PostgreSQL18:** original authenticated Pharmacy GRN/FEFO original 8, original tracked posting/release 3, original Pharmacy exact inspected/paid/over-return/wrong-event/API tests 4, real React/Chromium checkout/handover/physical inspected return 1 = **16/16 PASS**. Original UI posts real return HTTP **201**, verifies one SALE COGS and one RETURN COGS equal, original lot quarantined (5) and saleable (0), original invoice REFUNDED, wrong original sale event rejected, same idempotency key repeated HTTP 200 with exactly one original return row. The original authenticated paid partial refund and exact return semantics remain. Source-owned receipt `A00_232_ORIGINAL_REAL_REACT_CHROMIUM_PHARMACY_FASTIFY_PG18_PASS`. This is **not** a real merchant medicine witness or independent A6 certification.

Repeatable local command:
```sh
NODE_ENV=test A00_232_PHARMACY_REAL_REACT_QA=YES node scripts/a00-232-pharmacy-real-react-qa.mjs
```
Runner refuses CI and inherited external DB endpoints, compiles exactly G16-enabled React build locally, stages canonical 232 **unmodified**, applies the proposed future #247 only in the disposable PG18, runs original authenticated Chrome/React/Fastify/PG18 assertions, destroys own QA containers and temporary generated fixture, with no Production writes.

## Cross-writer preservation — same effective PG18 with post-232 repair

The review SQL is applied **after** the unmodified 232 migrations, in the same disposable database, not merely compared by source text. The exact `ozzyl_g16_bill_poster` owner, SECDEF flag, `ozzyl_app` EXECUTE grant and 232 installed ledger are checked at run-time.

- `NODE_ENV=test A00_COMBINED_DISPOSABLE_QA=YES A00_PG247_SERIAL_COMPAT_QA=YES node scripts/a3-232-g16-business-qa.mjs tracked-mixed` — original 3/3 tracked mixed paid-return/Nonstock salvage PASS.
- Same command mode `serial-partial` — original exact Serial partial **14/14 PASS**, wrong original, duplicates, partial repeated refund and signed custody checks.
- Same command mode `paid-partial` — original 3/3 paid mixed partial and refund allocation PASS.
- With `A00_FORGED_COMPLETE_APPROVED_PRINCIPAL_QA=YES A00_FORGED_COMPLETE_APP_POSTER_QA=YES`, the same repaired 232+review-patch SQL still rejects complete six Serial-unit/eight event same-XID forged `ozzyl_app`→approved-writer custody with exact **23514 `SERIAL_PACK_RETURN_ORIGINAL_SOURCE_REQUIRED`**, original Finance/Serial/Audit snapshot unchanged. Valid original mixed business path remains PASS.
- `NODE_ENV=test A00_232_WARRANTY_BOUNDARY_QA=YES A00_PG247_FINANCE_COMPAT_QA=YES A00_COMBINED_DISPOSABLE_QA=YES node scripts/a00-232-warranty-boundary-qa.mjs cash-role`: original 232 funded Warranty **6/6**, cashier/foreign tenant 403/404, stale session/actor SQL 42501 and wrong cash shift 23514 rejected without effects — **PASS** after review patch.
- Same command with `cash-only`: original 232 funded warranty, G10 claim-bound cash-only privileged tamper detected by deferred refund fence, original persisted salvage and amount parity — **PASS** after review patch. Both original Finance runs included disposable **72→232 migration replay** with no unauthorized 233rd installed ledger entry.

Thus the specific original #236 refund selector/Serial/Nonstock security effects have additional positive and negative *source-owned real Fastify/PG18* evidence under the amended function, not merely a string check. These are still A00 engineering receipts, **not** A2/A6 independent admission, original merchant historical-data recovery or physical stock acceptance.

## Mandatory remaining checks before admission/deployment

Independent A2 must review and approve this exact candidate SQL (including original #236 refund selector preservation and all seven omitted unnumbered alternatives), allocate migration slot **247/233rd migration**, obtain whole original 72→233 isolated authentic-data forward rehearsal and rollback/replay, verify no new SQL ACL/security or tenant exposure and immutable original Finance/Stock fingerprints. Independent A6 must run final combined exact-SHA whole-V1 12-area acceptance and actually qualify UI/merchant stock/hardware as applicable. Protected CP88 independently retrieved/decrypted paired R2 DB+private-media restore, application authenticated restored-readback and failback remain gated to the authorized owner non-CI host; current remote devices and Android remain offline.

**Production remains healthy on old `candidate-31d8e757`, original 72 migrations. No new deploy, owner-visible feature enablement, R2 credentials, customer historical writes or live schema changes.**
