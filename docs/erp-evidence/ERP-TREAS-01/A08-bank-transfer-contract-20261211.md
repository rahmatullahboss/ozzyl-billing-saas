# ERP-TREAS-01 / A08 — Internal Bank Transfer Proposal Contract

- Date: 2026-12-11
- Agent: A08 (Payments/Treasury/Tax)
- Branch: `a08/treas-bank-transfer-contract-20261211`
- Base: `origin/main` @ `3c10b793` (feat(ap): add by-supplier AP aging grouping)
- Scope: ONE bounded treasury pure-contract slice only (no provider integration, no posting, no DB)

## What was implemented

New isolated pure contract module for internal bank/cash-account transfer proposals:

- `src/treasury/bank-transfer-contract.ts`
- `tests/bank-transfer-contract.test.ts`

Contract surface:
- `validateBankTransferProposal(input)` — normalizes/validates a shop-scoped internal transfer proposal.
- `planBankTransferLegs(proposal)` — returns two linked balanced legs (DEBIT from source, CREDIT to destination) as pure data only; no DB, no posting.
- `authorizeBankTransferExecution(input|proposal)` — fail-closed execution-intent gate; returns a handoff intent only when approved.

Fields: `fromAccountId`, `toAccountId`, `amountMinor` (integer > 0), `currency` (`BDT` only), `shopId`, `requestedBy`, `approvedBy` (optional).

Fail-closed rules covered:
- same account (`BANK_TRANSFER_SAME_ACCOUNT`)
- missing/empty shop (`BANK_TRANSFER_INVALID_SHOP_ID`)
- non-integer / non-positive / unsafe amount (`BANK_TRANSFER_INVALID_AMOUNT_MINOR`)
- unapproved execution (`BANK_TRANSFER_UNAPPROVED_EXECUTION`)
- invalid/empty approvedBy value (`BANK_TRANSFER_INVALID_APPROVED_BY`)
- invalid currency/non-BDT (`BANK_TRANSFER_INVALID_CURRENCY`)
- missing actor/account IDs (`BANK_TRANSFER_INVALID_*`)
- self-approval/maker-checker violation (`BANK_TRANSFER_SELF_APPROVAL_FORBIDDEN`) — extra fail-closed control

## Local QA (targeted)

Command (used existing `node_modules` symlink in worktree):

```sh
npx tsx --test tests/bank-transfer-contract.test.ts
```

Result: **PASS** — 10 tests, 10 pass, 0 fail, 0 skipped.

## Boundaries / non-goals

- No DB schema, no repository, no route, no UI.
- No provider integration.
- No journal posting / no ledger write (A01 owns journal).
- No automatic balancing entries.
- No changes to existing files.

## Files changed

- `src/treasury/bank-transfer-contract.ts` (new)
- `tests/bank-transfer-contract.test.ts` (new)
- `docs/erp-evidence/ERP-TREAS-01/A08-bank-transfer-contract-20261211.md` (new)

## Blockers / next

- Blocker: none for this pure-contract slice.
- Next (separate bounded slices): shop-scoped cash/bank account registry contract, transfer persistence/repository (RLS/shop-scoped), statement import fingerprint/duplicate-detection contract, reconciliation/match review contract, A01-coordinated posting handoff (only after approval/evidence). External provider/settlement proofs remain explicit blockers where not available.
