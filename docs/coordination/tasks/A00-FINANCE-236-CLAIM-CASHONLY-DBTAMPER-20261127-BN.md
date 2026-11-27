# A00 — Finance 236: Claim-linked CASH-only adversarial DB-tamper acceptance

**Review date:** 2026-11-27  
**Base Integration SHA:** `53bcf272e220db38f24995f523cd93feea196b00`  
**Tested DB:** fresh, disposable native PostgreSQL18 `g16qa`, 72 historical installed steps upgraded through all proposed 231 stages by the canonical migrator; migration replay 231/231. Never a production database.

## Executed result

Command:

```sh
A00_G16_231_CASH_ONLY_TAMPER_QA=YES NODE_ENV=test node scripts/a00-v1-231-cash-only-privileged-tamper-qa.mjs
```

**Actual exit 0.** Original authenticated owner and signed-warranty fixture, unchanged source and business assertions, executed the real protected original warehouse/serial/Finance partial-return writer and staged original **CASH 500 + EXCHANGE_CREDIT 1500** refund records in the same PostgreSQL transaction.

A deliberately privileged **QA-only** `SECURITY DEFINER` helper is installed transiently **inside that disposable database**, and nowhere in the application migration manifests. The helper is guarded by `current_database()='g16qa'`, original `session_user='ozzyl_app'`, and matching `app.shop_id`, and is dropped automatically on disposable Docker container destruction. It deletes the internal-credit refund (and its original source allocation) *in the same transaction*, simulating a compromised elevated writer. The original transaction then observes **exactly one claim-linked CASH refund of 500**, with no G10 credit or physical payout evidence.

Real original PostgreSQL18 `SET CONSTRAINTS g16_tracked_refund_allocation_complete_guard IMMEDIATE` fails with **SQLSTATE 23514**; this is an observed guard rejection, not just a source-text inspection. The test demands a genuine observed CASH-only row and the 23514 rejection, and then demands the original claim, payment, refund, G10, stock, serial and drawer `facts()` be **identical** after the aborted transaction. No invalid refund is committed.

The *same test run* completed the original six warranty positive cases, approved real 500 physical + 1500 G10 internal payout/receipt with browser replay, actual positive stock/COGS salvage and migration constraints, then removed the disposable container. Key successful receipts: `A00_231_CLAIM_BOUND_CASH_ONLY_PRIVILEGED_TAMPER_FENCE_PASS`, `A00_V1_231_FULL_AUTHENTICATED_FINANCE_SALVAGE_PASS`, `AGENT6_CANONICAL_DISPOSABLE_DESTROYED`. Focused permanent contract tests (including role/source controls and real 231 custody catalog) **8/8 PASS**.

**Limit of the evidence:** The helper simulates a compromised **privileged database writer**. The ordinary `ozzyl_app` does **not** have any such helper in production or permission to delete refunds. This verifies *defense in depth against a cash-only corrupted transaction reaching the original deferred constraint*; it is **not evidence** of an actual exploitable production app or a full semantic review of every wrong actor/branch/epoch or manual-bank/mobile pairing through the genuine protected writer. Those acceptance permutations, seven alternate custody/COGS semantics, owner inventory, recovery and physical hardware are separate release gates. The source selector 236 and all historical registered hashes remain unchanged.

## Production release decision

`npm run release:v1:admission:check` continues to return **exit 2**, with verified canonical installation (72 raw historical rows), and exact unresolved issues `INSTALLATION_CENSUS_NOT_ATTESTED`, `NOT_ALL_INSTALLATIONS_INSPECTED`, `UNENUMERATED_INSTALLATIONS_REMAIN`. No live migration, Main merge, production deploy, financial writer change, role grant, SMS/provider activation or signing-key operation performed.
