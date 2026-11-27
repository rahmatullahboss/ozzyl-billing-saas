# A00 — V1-231 paid mixed partial return and authentic warranty-denial acceptance

**Date:** 2026-11-27 (Asia/Dhaka)  
**Exact source baseline:** `196beeb22d0779d1800329b9e14aeeda1297d807`  
**Database:** disposable native PostgreSQL18, original 87 + 144 proposed = **231** migration entries.  
**Status:** focused positive/negative **PASS**; all-prohibited-claim-pairing certification **HOLD**. SQL 245 remains a review-only candidate.

## 1. Original paid mixed tracked partial return — PASS

Reproducible run:

```sh
A00_G16_231_PAID_MIXED_PARTIAL_QA=YES NODE_ENV=test node scripts/a00-v1-231-g16-partial-returns-qa.mjs
```

**Actual exit 0**, marker `A00_G16_231_ORIGINAL_TRACKED_PAID_PARTIAL_PHYSICAL_COGS_PASS`.

The runner stages the complete numbered 231 proposal through the **original canonical migration script**, then reuses Agent A's existing `agent-a-sealed-sales-pg18-qa.ts` with its original nonmodified assertions and original Fastify-authenticated business routes. Three prerequisite/target scenario labels PASS. Specifically, the original tracked same-line mixed paid partial test established:

- customer invoice has original `MANUAL_BANK` 600-minor units collected; one original partial return allocates exactly **600 to one refund source** and one return identity;
- two intact received pieces restock; two damaged serials are `RETURN_NONSTOCK`; the remaining unhanded reservation is released without phantom restock; original stock/Cogs movement corresponds to exactly **200** cost minor in the physical receipt;
- **four** original RETURNED serial events linked to the same return; expected serial states and physical balance; invalid damage member lists, wrong pack, missing inspection, wrong/duplicate IDs rejected with unchanged stock state;
- simultaneous idempotent original return requests commit once and replay same return ID; post-return nonstock inspection, HOLD, restore denial, and exact pack open evidence flow checked by existing fixture when selected.

The test has **3/3 original scenario labels** including metadata/RLS prerequisite and physical GRN setup. Do not double count the source fixture's subassertions as separate named top-level cases. This is **not** a rerun of the previous 11 full-return labels; both cover different parts of G16. The generated QA runner sets those unrelated full-return success booleans to **false**.

## 2. Authenticated warranty/cash downgrade negative cases — PASS

Reproducible run:

```sh
A00_V1_230_FINANCE_BUSINESS_QA=YES A00_V1_G11_NUMBERED_231_QA=YES A00_FINANCE_236_REAL_NEGATIVE_QA=YES NODE_ENV=test node scripts/a00-v1-230-finance-original-qa.mjs
```

**Actual exit 0**, marker `A00_V1_REAL_CLAIM_APPROVED_PAYOUTLESS_AND_APP_G10_FORGERY_DENIED_PASS`, plus original full authentic cash/warranty/stock positive markers. This runs the original Agent2 source-owned `agent2-active-g16-exchange-boundary-pg18-qa.ts`, unchanged business assertions, on the exact full QA-only 231-schema with temporary expected-ledger substitution.

New required assertions pin pre-existing genuine original negative receipts rather than silently inferring rejection from source code:

- Approved paid-backed warranty **DOWNGRADE** with 500-minor customer refund and no physically confirmed payout → authenticated original HTTP **422**, `G16_WARRANTY_CASH_DISBURSEMENT_REQUIRED`, before any claim settlement.
- Genuine scoped app transaction trying to forge the G10 `EXCHANGE_CREDIT` refund record → PostgreSQL **42501**; non-owner writer cannot manufacture refund money.
- Proper cash payout and G10 pair staged under the original protected composer's session; forced interruption **after** writes → original claim, serial, stock, cash, refund and drawer counts match pre-transaction state (100% rollback).
- Subsequent authorized cash downgrade (500 physical, 1,500 internal G10), concurrent same-key replay, browser receipt/ledger checks and six original positive warranty cases still PASS.
- 72 baseline migrated to 231, replay zero; original financial writer and source scripts unchanged, Docker cleanup completed.

**Remaining important negative gap:** this authentic rejection tests payout absent at the public writer boundary, and direct generic app refund forgery; it does **not** directly execute a malformed claim-bound *cash-only refund record* accepted by selector 236 but rejected specifically by the deferred `refund_records` guard at commit. It also does not independently test every wrong-branch/epoch/manual-bank-mobile pairing of that exact scenario. Finance owner must verify these before final equivalence certification or an additional restrictive successor. Previous actual `pg_proc` / `pg_trigger` guard-chain test has already proved that the deferrable G10 and physical payout guards are installed, enabled and correctly scoped. Do not loosen those guards.

## 3. Original protected warranty refund deferred-guard negative — PASS

New executable `scripts/a00-v1-231-warranty-deferred-adversarial-qa.mjs` reuses the original authenticated Agent2 owner/warranty fixture and 231-entry canonical migration, with **temporary** source-only fault injection in the cash branch (original repository source and business writer untouched). It calls the actual protected original warranty return writer from the authenticated app transaction, verifying the same-transaction CASH 500 and EXCHANGE_CREDIT 1500 refund record identities, but deliberately **does not write G10/physical payout**. Forcing the installed `g16_tracked_refund_allocation_complete_guard` constraint immediately returns PostgreSQL **23514**; the transaction rolls back, with original claim/partial return/refund, G10, serial, stock, cash/drawer counters and states equal to before. Normal authentic 500-physical/1500-G10 positive settlement, browser receipt/replay, six funded cases and salvage/COGS still pass in the same execution; disposable container destroyed. Source contract tests 6/6 PASS. Reproduce:

```sh
A00_G16_DEFERRED_ORIGINAL_231_QA=YES NODE_ENV=test node scripts/a00-v1-231-warranty-deferred-adversarial-qa.mjs
node --test tests/a00-g16-231-deferred-guard-contract.test.mjs tests/a00-g11-g16-231-contract.test.mjs
```

The same real 231 disposable run now also attempts four unauthorized **generic app** direct `refund_records` inserts separately: `CASH`, `MANUAL_BANK`, `MANUAL_MOBILE`, and `EXCHANGE_CREDIT`. All are rejected under actual PostgreSQL authority/constraint enforcement: **42501 direct privilege denial** or **23514 tracked-refund allocation/claim guard**, never a successful refund; complete original finance/stock/serial readback is identical before and after. The original cash/warranty suite afterward remains PASS. The temporary QA runner requires the explicit `A00_231_G16_UNAUTHORIZED_DIRECT_REFUND_FOUR_METHODS_42501_OR_23514_PASS` marker from the executed source fixture, not merely an expected rejection assertion in source. This strengthens the **direct app refund forgery** coverage, but does not grant the generic app an original restricted writer role or prove all potential malformed cash-only *protected writer* pairings.

This is **original protected-writer split without required G10 or physical disbursement**, not a direct successful attempt at crafting a *CASH-only* refund record that bypasses the original writer. Do not claim that every invalid method, actor, branch or epoch permutation is certified. The proposed 236 selector remains unchanged, still subject to final finance owner signoff.

## 4. Release posture

No change to prior registered 87, proposed 102–245 hashes, historical authority, original Finance/stock writer or application runtime. These are QA-only scripts and evidence. Current G11/G16 ACL proposed 245 and Agent6's alternative must remain mutually exclusive until review. The seven Serial/Custody/COGS alternatives are narrowed by original positive physical returns but still need owner-grade semantic closure and negative invariants. Final frozen exact-SHA independent certification, installation roster checksums, physical Android10 hardware, signing and operator recovery approval remain **HOLD**.

**No production SQL, Main merge, SMS activation or deployment.**
