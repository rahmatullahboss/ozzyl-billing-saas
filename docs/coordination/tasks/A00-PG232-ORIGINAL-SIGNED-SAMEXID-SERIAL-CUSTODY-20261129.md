# A00 — Signed original application same-XID Serial/Custody negative execution

**Date:** 2026-11-29. **Base Main:** `de202b520871e571a110638f212708b690d63b57`.
**Task:** `task/a00-pg232-original-signed-samexid-20261129`.
**Scope:** adds four nested adversarial cases inside the **existing original authenticated** `scripts/agent-a-sealed-sales-pg18-qa.ts` Serial Partial workflow; source application, PostgreSQL historical 87 registered SQL, 145 pinned proposals, canonical registry, Production, and Android files are unchanged.

## Exact original transaction and principal

The fixture creates a real isolated PostgreSQL18 shop, owner/member, valid hashed signed session, tracked invoice with a delivered **sealed box** and a separately delivered **loose original Serial**. An `ozzyl_app` login with the exact shop-local transaction context then:
1. Inserts real original `invoice_order_partial_returns` header in that **same transaction**.
2. Inserts correctly amount-matched manual-bank refund evidence tied to the genuine original cashier and original branch in that same transaction.
3. Calls the existing original authorized SECURITY DEFINER `g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)` using the owner's authentic session SHA-256 and G16 epoch 1.
4. Supplies a forged attempted return for either the loose original line or the sealed box original line. Error must occur inside the actual restricted Serial branch and roll back the entire transaction.

The four attacks and exact rejects:
- Loose original line with missing mandatory physical serial identity: `23514 / SERIAL_PARTIAL_RETURN_EXACT_SERIALS_REQUIRED`.
- Loose line presented with **a different genuine serial number not belonging to that invoice line**: `23514 / SERIAL_PARTIAL_RETURN_QUANTITY_MISMATCH`.
- Packed line missing intact physical pack evidence: `23514 / SERIAL_PARTIAL_RETURN_INTACT_PACK_REQUIRED`.
- Packed line presented with **a distinct genuine box ID not belonging to that invoice line**, though marked intact: `23514 / SERIAL_PARTIAL_RETURN_QUANTITY_MISMATCH`.

These are **not** raw table writes using a privileged synthetic owner, and not HTTP 403-only. The first test run exposed an incorrect QA expectation, not an application defect: original function delegated to `g16_apply_exact_serial_partial_return` and returned its genuine first error. Corrected assertions, then added two explicit wrong-original variants.

After **every rejected same-XID original-function transaction**, compare both original physical/custody facts and deterministic row-content MD5 of all rows of **14 actual shop tables**: header/line partial returns, refunds, original payments, stock movements, COGS, Serial events and units, pack memberships and events, location stocks, catalog inventory, idempotency keys, audit events. All before/after values are exactly equal. No external payment/SMS activation, no Production writes, no mock session.

## Actual 232-schema authenticated test receipt

```sh
NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs serial-partial
```

Final **exit 0** (~35.076 s), original **14-case** Fastify/PostgreSQL18 suite PASS, `A00_G16_232_AUTHENTICATED_EXACT_SERIAL_PARTIAL_PASS`, `A3_232_SERIAL_PARTIAL_ORIGINAL_AUTHENTICATED_PASS`, isolated disposal cleanup PASS. The four SQL attacks are nested in an existing original case and are **not counted as four new independent suite cases**.

## Separate A2 checkout and independent scoped source review

Dedicated A2 checkout detached at exact `6662b1c790f602f5c87aab83e8729d5e187b22e3` executed the original authenticated 232-schema Serial Partial QA command, exit **0** (~35.689s), with 14 original cases and disposable cleanup PASS. A separately invoked A2 read-only diff reviewer (first broad attempt timed out with no verdict; subsequent bounded diff review succeeded) gave **scoped PASS**: verified original signed `ozzyl_app` transaction, 4 malformed unit/pack cases, actual existing SECURITY DEFINER path, exact 23514 denials and 14-table hash parity. **Full seven-alternative A2 semantic admission remains HOLD.** The reviewer did not independently execute the DB test or sign the V1 release.

**Remaining semantic limitation:** This directly verifies genuine signed approved original writer rejecting malformed same-XID *input and wrong original unit/pack association*. It does not prove that a hypothetical privileged/unrestricted writer can insert a full malformed deferred mixed-return partition yet still satisfy all final triggers; original deferred mixed partition and complete seven-excluded-source semantic equivalence remain A2 HOLD. This is not independent A2 signoff or final A6 physical/recovery certification.
