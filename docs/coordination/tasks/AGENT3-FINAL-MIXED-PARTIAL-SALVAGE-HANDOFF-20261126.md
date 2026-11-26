# AGENT 3 — Paid mixed partial return and original COGS salvage handoff (2026-11-26)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Base integration:** `005b9e16ab17ae34946c086d095d519479102acb`  
**Agent 3 branch:** `task/agent3-final-mixed-return-salvage-20261126`  
**Admission:** **HOLD FOR A00/AGENT6 REVIEW**. No registered, historical, or production SQL was modified, and SMS remains disabled.

## Defect classification: actual implementation regression, not merely a stale fixture

Agent6's final canonical 221-migration packet reports its prior authenticated test failing at paid tracked partial return with HTTP **409** `G16_PARTIAL_RETURN_REFUND_INVALID`. Agent 3 independently reproduced this error against the **effective original `pg_get_functiondef` from the disposable 221-schema** using the original Fastify, session cookie, owner/shop, purchase GRN, physical packs, tracked order and genuine refund/partial writer. Two concurrent identical return requests failed **409/409** with that exact code. Database check verified **0** partial-return rows, **0** refund records, and no change to stock after both failed requests.

The effective function came from proposed forward **232** (`sql/candidates/agent3_g16_same_tx_funded_cash_downgrade_UNNUMBERED.sql`). Its refund lookup selected only `EXCHANGE_CREDIT`, while its validity predicate allowed ordinary `CASH`, `MANUAL_BANK` and `MANUAL_MOBILE`. The API's original writer correctly creates ordinary method-specific `refund_records`, so this was a real implementation mismatch. A second genuine compatibility issue was exposed after the first correction: forward 232 overwrote the previously implemented *damaged mixed-pack* `damaged_unit_ids` computation/insert, leading to `SERIAL_DAMAGED_PACK_CONDITION_INVALID` in the same approved flow.

## Proposed source correction (no canonical admission yet)

- **Additive unnumbered SQL:** `sql/candidates/agent3_g16_partial_refund_method_repair_UNNUMBERED.sql`
- **Reproducible source-anchored generator:** `scripts/agent3-build-partial-refund-method-repair.mjs`
- **QA-only original vs patched 221-schema driver:** `scripts/agent3-final-mixed-221-qa.mjs`
- **Pinned original 232 candidate SHA-256:** `e934fece1e4f104a68aa18c60382cc899bd935c048144c4fdf17216445950cb0`
- **New unnumbered correction SHA-256:** `0dc0a669a6d7e7a77b215c6d84c9534ccbc5fabeaa2b3cd27db3fad6bf1133bd`

The new function derives from the exact prior 232 source and transplants only the earlier, manifest-pinned mixed damaged-pack validation from `agent_a_tracked_mixed_pack_return_UNNUMBERED.sql`. It selects `EXCHANGE_CREDIT` **only with a warranty exchange claim**, and a single full-amount `CASH`/`MANUAL_BANK`/`MANUAL_MOBILE` record for ordinary returns. The existing G10 two-record split continues to select its exchange-credit component and verify its physical cash remainder. All preexisting guard paths are retained: same-transaction `xmin`, original actor/tenant/session/epoch, branch and open shift, payment source history, conservation, serial exactness, warranty split, restricted cash/poster role, and idempotency. The overlay issues **no GRANT**. Before/after function execution ACL was equal.

**Do not directly register or renumber this candidate in Agent 3.** Agent6 and A00 must review the additive source, allocate a new forward identity after the existing 221 proposal without rewriting proposed 232 or historical checksums, verify admission and provenance across their full 221+ schema, and freeze a final exact combined candidate.

## Executable disposable QA

Run inside this task branch with Docker and local Node modules installed, and without any external PostgreSQL environment variables:

```sh
node scripts/agent3-build-partial-refund-method-repair.mjs
AGENT3_FOCUSED_221_QA=YES AGENT3_FINAL_221_QA=YES node scripts/agent3-final-mixed-221-qa.mjs
node --test tests/agent6-forward-manifest-contract.test.mjs tests/agent6-reconcile-installations.test.mjs
node --import tsx --test tests/ri-exact-source-proof.test.ts
npx tsc --noEmit
```

The focused mode reuses previously successful exact 221-schema Agent6 authenticated cash/warranty suites rather than repeating expensive Chromium tests. The non-focused mode also runs both existing suites; it passed prior to adding the original-versus-fixed and two additional ordinary method matrices. The test runner creates a fresh labeled disposable `postgres:18-alpine` container, applies 72 historical migrations then 149 forward proposals for 221 entries, validates replay 0, reads effective function with `pg_get_functiondef`, temporarily reactivates its saved original definition **inside the disposable database only** to assert the negative, reapplies the unnumbered fix, then repeats independent authenticated positive flows for each refund method. All synthetic work uses isolated shops and original purchase/stock writers; it never reaches a live database. Docker container cleanup verified.

### Observed results

| Acceptance | Result |
|---|---|
| 72→221 upgrade, 149 applied, replay 0/221 | PASS |
| 221 effective original function HTTP 409/409, exact `G16_PARTIAL_RETURN_REFUND_INVALID` | PASS (negative reproduced) |
| Original failure has 0 persisted partial rows, 0 refunds, unchanged stock | PASS |
| Patched effective function method eligibility and unchanged function ACL | PASS |
| Authenticated paid `MANUAL_BANK` mixed intact/damaged sealed packs with reservation cancellation | PASS |
| Authenticated paid `MANUAL_MOBILE` original mixed partial return | PASS |
| Authenticated ordinary `CASH` original mixed partial return, real open shift | PASS |
| Exact damaged serials and held quarantine custody, opened damaged pack | PASS |
| Concurrent same-key partial return and salvage, replay not duplicated | PASS |
| Bad physical evidence, stale/duplicate operations, unapproved location rejected without mutation | PASS |
| Original `RETURNED` → persisted `NONSTOCK_SALVAGED` same unit/origin, stock movement and verified original COGS | PASS |
| Salvage example: 1 restored piece, 100 known COGS minor units, unknown cost null | PASS |
| Financial payment allocation 600 to one original payment, no second credit/refund on salvage | PASS |
| App migration-ledger restriction and cash/poster restricted-role separation | PASS |
| Agent6 existing authenticated warranty/cash/zero-backed tests on same overlay, first full run | PASS |
| Manifest/installations contract tests | **9/9 PASS** |
| COGS provenance unit tests | **14/14 PASS** |
| TypeScript `npx tsc --noEmit` | PASS |
| Disposable QA container cleanup | PASS |

### Required final A00 / Agent6 actions

1. Review this branch and candidate SQL. Compare with the frozen 232 and earlier damaged-pack source, and preserve all original registered checksums.
2. Admit via **new, additive, numbered forward migration** only after full canonical installation-lineage and restricted-role review; do not silently overwrite 232 or canonical 221 manifest.
3. On the exact A00 combined freeze, run full (non-focused) transaction, payment, stock, serial, COGS, cash shift, G10 and multi-shop/permission regression suites and record immutable evidence. Confirm idempotency and refund allocation under competing different keys.
4. Leave any real installation roster, production migration, release or external/merchant prerequisites clearly **BLOCKED** until owner authorization. **No production deployment.**

**Handoff:** Agent 3 implementation and isolated target acceptance complete; A00 solely owns merge and final admission. This isolated evidence is not a claim that production installation lineage has been reconciled.
