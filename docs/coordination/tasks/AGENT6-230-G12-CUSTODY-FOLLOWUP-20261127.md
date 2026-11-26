# Agent 6 — Full numbered G12 acceptance and custody schema review

**Date:** 2026-11-27 (BD)
**Baseline:** e8a0deda8f44abb9faefe0c75b08f53e63ae5836
**Earlier package integrated by A00:** 2bfbcbe94231e4f9d2827f124e143df84fe27613
**Current status:** QA_ONLY / ADMISSION HOLD. This follow-up is an independent patch; do not re-merge the old whole-source package.

## G12: full numbered 230-schema acceptance PASS

Command: AGENT6_G12_230_DISPOSABLE_QA=YES NODE_ENV=test node scripts/agent6-v1-230-auth-g12-qa.mjs

**Result: 18/18 PostgreSQL18/Fastify checks PASS.** This time the canonical migrator applied the exact 230-entry provisional manifest in a disposable PostgreSQL18 database. The G12 draft is forward migration 243, not an unnumbered separate sidecar. Checked authenticated bearer/cashier separation, tenant RLS, spoof prevention, real route injection, optimistic revision/concurrent writes, immutable discard/replay denial, retention cleanup, quota, revoked access, and that invoice/payment/refund/stock remain untouched. The source Agent06 runner contains a stale **unrelated G10 synthetic exchange stub**; the wrapper excludes only that block and preserves all 18 G12-specific tests including financial-zero. Do not claim G10 acceptance from this run.

## Full numbered 230 schema: replay/rollback/restore PASS

Command: AGENT6_V1_DISPOSABLE_PG18=YES AGENT6_EFFECTIVE_AUDIT_WRITE=YES NODE_ENV=test node scripts/agent6-v1-230-pg18-qa.mjs

**PASS:** historical 87; full 230; failed step 244 atomic rollback to 229; replay 230 without reapply; original historical SHA intact; checksum tampering denied; independent disposable pg_dump/pg_restore verifies 230 ledger entries. Docker cleaned. Added an explicit check for the final PostgreSQL Docker post-init startup, because the transient init server had caused early connection termination on two earlier attempts. This is a QA harness fix, not business/schema code.

## Seven omitted serial/custody/COGS candidates: actual effective-schema evidence

See the exact machine artifact: [AGENT6-V1-230-CUSTODY-EFFECTIVE-SCHEMA-AUDIT-20261127.json](AGENT6-V1-230-CUSTODY-EFFECTIVE-SCHEMA-AUDIT-20261127.json).

Comparison against effective pg_proc and pg_trigger in the full 230 database identifies **four candidate-only function names and three candidate-only trigger names absent from current final schema**:

1. a00_sealed_loose_return_compat_UNNUMBERED: function g16_restore_original_sealed_return_internal absent.
2. serial_p0_g16_exact_partial_return_UNNUMBERED: functions and triggers g16_serial_partial_return_history_guard and g16_serial_partial_line_complete absent.
3. serial_p0_joint_partial_nonstock_UNNUMBERED: function and deferred trigger g16_joint_serial_partial_complete absent.

The four other alternatives overlap final named functions/triggers, but this does not prove the function bodies semantically equivalent:
- agent_e_g16_joint_pharmacy_cost_salvage_UNNUMBERED
- serial_p0_g16_nonstock_disposition_UNNUMBERED
- serial_p0_joint_nonstock_disposition_UNNUMBERED
- serial_p0_sealed_sale_custody_UNNUMBERED

**27 Nov additional actual PG18 catalog evidence:** the full 230 installed database has **two active, initially-deferred, deferrable constraint triggers on invoice_order_partial_return_lines**: g16_serial_combined_partial_line_complete and g16_partial_mixed_return_complete. The former's current effective function has count-bound verification of received units, event-count matching, and same-transaction event proof. The table electronics_serial_partial_return_units also has the active serial_partial_return_evidence_guard trigger. These provide explicit structural successor evidence for the old serial partial-return trigger names, but not definitive behavioural parity. The public full tracked return, sealed full return and loose full return functions all exist; **the public effective function's inspected text did not literally call both named sealed/loose helpers**, so source-level existence is *not* enough to certify the obsolete sealed helper as superseded. A00/G16 must verify actual public entrypoint dispatch and real sealed+loose full-return acceptance before deciding if further additive SQL is needed.

**Important:** Missing names alone are not proof of a missing security/physical-stock invariant; equivalent behavior might be implemented by another canonical writer/trigger. Likewise a matching function name does not certify parity. Do not append all seven alternative SQL files. G16/serial/pharmacy owners must check final original sale/partial/full return, nonstock COGS, immutable event count, same-transaction and negative authority tests, and decide whether a single additive successor is required.

## Finance 236: semantic ambiguity remains

Proposed 236 selector admits CASH, MANUAL_BANK, MANUAL_MOBILE, EXCHANGE_CREDIT and prioritizes EXCHANGE_CREDIT. Its manual/cash acceptance does not directly require a NULL warranty_exchange_claim_id. Agent3's alternative explicitly permits manual/cash selection only on non-warranty partial returns. This is a real SQL predicate difference, **not yet a reproduced forbidden financial posting**. Agent3 and A00 must prove the same effective numbered function accepts ordinary cash/bank/mobile and valid warranty split, but rejects mixed/duplicate/unapproved warranty cash-only evidence, wrong owner/branch/session/epoch, and preserves rollback and replay. Do not edit 236's pinned bytes; add a single reviewed restrictive successor if and only if tests establish need.

## A00 integration and release boundaries

- A00 has already integrated the earlier 230-coverage package. Review this new follow-up only.
- A00 should rerun G12 230 on exact combined SHA, collect G16/custody & Agent3 finance signoffs, then ask Agent5 for independent final exact-SHA certification.
- AG09L must confirm G11 consent, marketing-schema-only and provider-OFF constraints on the frozen candidate.
- Source audit findings cannot be upgraded to production admission without installation-specific historical ledger census, number reservation, operator approval, relevant real merchant/hardware and recovery evidence.

No registered SQL/manifest change, no production SQL, no deployment, no SMS or external provider activation.
