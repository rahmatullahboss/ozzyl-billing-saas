# GL-01 / A01 — Payment->GL source admission contract (pure)

- **Date:** 2026-12-11
- **Agent:** A01 (Finance/GL)
- **Base:** `origin/main` @ `3c10b793` (`feat(ap): add by-supplier AP aging grouping`)
- **Branch:** `task/a01-gl-payment-source-contract-20261211`
- **Worktree:** `/tmp/opencode/a01-gl-payment` (fresh, isolated from `origin/main`)

## Scope (bounded, unblocked)

Implemented ONE isolated pure GL contract module for a future payment->GL source admission gate. **No DB, no posting, no runtime activation, no route wiring, no account mapping resolution, no journal proposal/writer.**

## Read-only discovery / pattern inspection

- `AGENTS.md`
- `docs/POS-ERP-MASTER-ORCHESTRATOR-BN.md`
- `docs/POS-ERP-PARALLEL-AGENT-PLAN-BN.md`
- `docs/POS-MASTER-ROADMAP-BN.md` (context; tracker remains canonical status authority)
- Pattern inspected: `src/retail/gl-expense-source.ts` (fail-closed admission + reason codes + digest/receipt pattern)
- Pattern inspected: `src/retail/gl-journal-report.ts` (pure projection style)
- Existing adjacent implementation noted (not modified): `src/retail/gl-payment-source.ts` + `tests/gl-payment-source.test.ts` (GL-05B payment proposal builder / different slice)

## Implementation

New files only:

1. `src/retail/gl-payment-source-contract.ts`
   - Pure function `assessPaymentSourceContract(candidate)` for future payment->GL source admission.
   - Requires explicit `shopId` (UUID), `sourceKey` (64-char lowercase hex digest), `mappingId` (UUID), `currency` exactly `BDT`.
   - Requires balanced minor amounts: `debitMinor` and `creditMinor` must be valid non-negative minor integer strings (<= int64 max), both positive, and equal.
   - Fail-closed by default: always returns `status: 'BLOCKED'`, `canPost: false`, `mode: 'PAYMENT_SOURCE_ADMISSION_CONTRACT_ONLY'`.
   - Explicit reason codes: `SHOP_ID_INVALID`, `SOURCE_KEY_INVALID`, `MAPPING_ID_INVALID`, `CURRENCY_NOT_BDT`, `AMOUNT_INVALID`, `AMOUNT_NOT_POSITIVE`, `AMOUNTS_UNBALANCED`, `PAYMENT_SOURCE_NOT_ADMITTED`.
   - Valid-looking candidates are still blocked with `PAYMENT_SOURCE_NOT_ADMITTED` (no posting/mapping/runtime activation in this slice).
   - No DB, no side effects.

2. `tests/gl-payment-source-contract.test.ts`
   - Covers valid fail-closed decision, canPost always false, invalid shopId/sourceKey/mappingId, non-BDT currency, invalid/overflow amounts, zero (non-positive), unbalanced amounts, max safe balanced amount, multi-reason accumulation, and mixed zero/positive case.

## Targeted local QA

Command (used existing node_modules symlink per instruction):

```bash
ln -sfn /data/pos/pos-gl05be-qa-20261209/node_modules node_modules
npx tsx --test tests/gl-payment-source-contract.test.ts
```

Result: **PASS** — `tests 14 / pass 14 / fail 0` (duration ~386ms). Source-level, local only.

## Files changed

- `src/retail/gl-payment-source-contract.ts` (new)
- `tests/gl-payment-source-contract.test.ts` (new)
- `docs/erp-evidence/GL-01/A01-payment-source-contract-20261211.md` (new, this handoff)

## Not done / boundaries

- No DB schema/migration.
- No journal posting/writer, no account mapping resolution, no runtime activation.
- No changes to existing `gl-payment-source.ts` proposal builder.
- No push to `main`, no merge.
- No prod deploy, no destructive commands.

## Blockers / next

- **Blocker (by design):** this contract only admits structure/rules; it never authorizes posting (`canPost=false`). A future slice must bind a real payment source payload, resolve/validate an approved mapping, produce a balanced proposal, and enforce locked-tx idempotency/replay rules before any posting path is considered.
- **Next (A01-owned, separate slice):** connect this admission gate to a concrete payment-source -> GL mapping/proposal contract (reusing existing GL proposal/check patterns) with explicit source identity/digest and replay comparison; keep posting blocked until A00/A01 controlled posting evidence exists.
- **Coordination:** A01 owns journal/mapping authority; coordinate with A08 (payments/settlement) and A00 (shared contracts/migration/release) before any shared writer or runtime wiring.
