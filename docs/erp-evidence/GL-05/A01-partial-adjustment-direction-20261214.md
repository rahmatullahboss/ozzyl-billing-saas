# GL05AK — Source-bound Partial Return GL direction (staged, not deployed)

Canonical baseline b33081d6f048fd5237468375eb21852829f30124. This is a purely read-only, non-executable direction preview for the next source-locked journal adjustment design.

Inputs: the existing same-transaction Owner GL05AJ tracked original immutable Invoice+COGS pair readback, GL05AF physical per-document cost and GL05AI credit/refund per-document evidence. Require exact document identity/count/credit, all restock lines matched, bounded nonnegative minor units, zero mixed legacy/full/nonrestock sources and aggregate ceiling no greater than booked original COGS. Fail closed on forged receipt, amount, duplicate or missing document; withhold monetary output on ANY mismatch.

For each matched document, the *illustrative* COGS reversal direction is Inventory Asset DEBIT / COGS Expense CREDIT in precisely the restored physical cost. Document credit and recorded refund are shown for reconciliation only, NEVER represented as settled, final Receivable offset, tax allocation, bank payout, or posted journals. All capability flags false. This module has no SQL, no role grants, no API route and no financial mutation. The future writer must independently prove period open, historical chart mapping/actual inventory asset balance, return and original transaction locked replay, credit tax split, bank/manual settlement before GL money posting. Existing partial return GL writer remains disabled.

QA target: compile and focused tests for tampered paired receipt, duplicate/missing document, physical and credit mismatch, over-original ceiling, sum overflow, non-applicability and exact 33/34/33 cumulative money. No Main merge or deployment without current POS workspace PG18/TypeScript/browser build gates.
