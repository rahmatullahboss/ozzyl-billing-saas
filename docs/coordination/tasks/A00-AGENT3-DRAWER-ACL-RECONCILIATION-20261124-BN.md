# A00 — Agent 3 CASH drawer SQL authority reconciliation (2026-11-24)

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Source baseline:** `integration/a00-final-complete-20261122@07b01e16880fc571e7d8bca6214d79d014555330`
**Disposition:** QA-only security hardening accepted for A00 integration; **migration NOT_ADMITTED, V1 RELEASE HOLD**.

## Source-first finding

The current original Fastify adjustment route in `src/retail/cash-shift-routes.ts` invokes `public.g16_post_original_manual_drawer(...)`. That canonical function is installed by existing candidate #34, uses original `cash_drawer_events.g16_manual_request_key`, and has a restricted `ozzyl_g16_shift_handover_writer` owner and `ozzyl_app` EXECUTE.

An extra `public.g16_adjust_original_cash_drawer(...)` was introduced by the already-staged Agent 3 original CASH reclassification proposal. It has **no runtime source caller** (source search), and its function body uses `manual_adjustment_key`, which does not exist in the canonical pinned 110-candidate schema. Before correction, fresh QA PostgreSQL showed the extra function owned by the broad migration session and implicitly executable by PUBLIC, including billing/correction executor roles. This is not an approved second drawer writer and cannot be called working functionality.

## One narrowly scoped QA-only successor

`sql/candidates/a00_agent3_cash_drawer_acl_successor_UNNUMBERED.sql`:

- Requires the Agent 3 CASH proposal to be staged first; does **not** modify its bytes, the original 87 registered SQL files or the pinned 110 manifest.
- Changes only this redundant function's SECURITY DEFINER owner to the **existing** `ozzyl_g16_shift_handover_writer`.
- Explicitly revokes EXECUTE from `PUBLIC` and `ozzyl_app`; billing poster and correction writer therefore cannot execute it either.
- Retains the existing, **separately named canonical** `g16_post_original_manual_drawer` with its original app permission and business posting path.
- Does not add tables, a second ledger, a new cash command, a refund, a payout, or a production migration. Its immutable forward number/owner admission is **not** approved.

## Exact fresh local/disposable verification

Dedicated fresh `postgres:18-alpine`, `127.0.0.1:55743/g16qa` (synthetic only), with production DB env vars unset. Executed `scripts/a00-combined-candidate-fresh-pg18-qa.ts`: original **87 unchanged**, SHA-pinned **110/110 QA candidates PASS**, `schema_migrations` remains **87**. Then applied, in order, Agent 1 one-sided custody, Agent 3 original CASH, Agent 4 five Pharmacy proposals, Agent 3 immediate retail method, and finally **this** A00 ACL proposal: **9/9 successor SQL files applied without error**. None enrolled in the migration ledger.

PostgreSQL effective privilege checks on that fresh exact combined schema:

| Function | SECURITY DEFINER owner | ozzyl_app EXECUTE | bill poster | correction writer |
|---|---|---|---|---|
| `g16_adjust_original_cash_drawer` (redundant) | `ozzyl_g16_shift_handover_writer` | **false** | false | false |
| `g16_post_original_manual_drawer` (original route) | `ozzyl_g16_shift_handover_writer` | **true** | false | false |

Real authenticated Fastify/PostgreSQL 18 on the same fresh schema:

- `A00_COMBINED_DISPOSABLE_QA=YES G16_QA_PORT=55743 node --import tsx scripts/a00-g16-cash-http-qa.ts` — **6/6 PASS, 0 FAIL**, including canonical OWNER drawer adjustment, immutable replay, cashier/foreign denial, counted original payout, close and no double post. Script explicitly notes its initial original refund source was synthetically seeded, not created through a full browser sale.
- `AGENT3_IMMEDIATE_DISPOSABLE_QA=YES G16_QA_PORT=55743 node --import tsx scripts/agent3-immediate-cash-method-pg18-qa.ts` — **exit 0, all four evidence lines PASS**, including immediate CASH→Mobile and Bank→CASH method correction, original signed drawer, mixed-source full refund allocation, owner/shift/count, replay, duplicate and denied amount-only correction.
- The earlier combined `127.0.0.1:55741/g16qa` source (before final ACL narrowing, same Agent1/3/4/110 physical schema) ran original Pharmacy Fastify PG18 **22/22 PASS**. This is reusable scoped evidence, **not** an independent exact final 119-SQL Pharmacy certification.
- No real merchant money, production database, backup, role changes, deployment or operator inspection was performed.

## Exact blockers retained

1. The redundant Agent 3 function **is not functional** on current schema due to missing `manual_adjustment_key`; it is now deliberately unreachable from normal app users. Canonical adjustment remains working. A00/Agent 3 should formally retire or reconcile this legacy proposed SQL before final admission; do not expose the dead command as a new UI/API capability.
2. Agent 2 ACTIVE original G16 warranty exchange + physical old/new serial + original G10 financial + signed EMI is still **not** atomically executable.
3. The 110 + 8 + ACL candidate graph is **QA_ONLY / NOT_ADMITTED**. All authorized installed migration ledgers, forward-only numbering, effective role/grant audit and independent final combined-source acceptance are required.
4. Real customer/device/merchant, pharmacy licensed operator/inspection, actual provider settlement and approved backup/recovery applicability remain external release holds.

**A00 decision: accept only isolated source/ACL and test evidence. Do not merge advanced code to main, run production SQL, enable feature flags, deploy V1 or describe this QA as an independently certified complete Finance release.**
