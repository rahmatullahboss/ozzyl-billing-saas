# GL-05BM — Supplier AP/GL stored-receipt and audit tampering regression

**Date:** 2026-12-11. **Scope:** isolated local PostgreSQL 18 negative QA only. There is **no production SQL migration, source mutation, account-setting change, API endpoint or financial posting grant** in this change.

## Evidence and threat model

GL05BI private source-locked Purchase AP, Cash Payment, Supplier Return Gain/Loss and Cash Refund journal engines already exist, but GL05BJ's read-only reconciliation needs demonstrated rejection of **corrupted immutable journal/audit evidence**, not merely a passing valid receipt.

Added five destructive *negative* cases inside an expressly isolated, automatically deleted PostgreSQL 18 QA container:

1. Change the original Purchase GRN/AP journal's `receipt_digest` → `ORIGINAL_GRN_JOURNAL_CONFLICT`.
2. Change the recorded supplier cash payment journal receipt digest → `LINKED_JOURNAL_CONFLICT / CASH_PAYMENT_JOURNAL_INVALID`.
3. Change a physical supplier return journal receipt digest → `LINKED_JOURNAL_CONFLICT / SUPPLIER_RETURN_JOURNAL_INVALID`.
4. Change a cash refund journal receipt digest → `LINKED_JOURNAL_CONFLICT / CASH_REFUND_JOURNAL_INVALID`.
5. Leave the refund journal receipt unchanged but corrupt the linked `gl_journal_source_audit.source_digest` → `LINKED_JOURNAL_CONFLICT / CASH_REFUND_JOURNAL_INVALID`.

For a realistic corrupted-storage case the QA runs as the disposable database's superuser and disables triggers **only within a rolled-back local transaction** via `SET LOCAL session_replication_role='replica'`. Every mutation rolls back before the next check. After each case the original Owner readback must return `RECORDED_NONCASH_NOT_BANK_VERIFIED` and all linked journal receipts valid again. Real merchant tables are never used. No Production trigger, FORCE RLS or audit protection is disabled.

## QA performed

| Evidence | Result |
|---|---|
| Local fresh canonical PG18 migrations | 286/286 PASS |
| Local checksum replay | 286/286 PASS, zero new changes |
| Return Loss case (WAC loss) | PASS |
| Return Gain case (WAC gain) | PASS |
| 5 stored journal/audit corruption cases × 2 modes | **10/10 PASS** |
| Post-rollback clean-source readback after each case | PASS |
| Owner HTTP, tenant isolation and unverified bank gap 100 minor | PASS |
| Cash/return/refund replay, wrong account and closed period denial | PASS |
| Generic `ozzyl_app` financial posting function grants | Denied |
| Production accounting writes | **0** |

Commands executed on pcare isolated QA checkout:
`OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare NODE_ENV=test node --import tsx scripts/gl05bh-supplier-refund-reconciliation-pg18-qa.mjs`
`OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare NODE_ENV=test GL05BH_QA_GAIN=1 node --import tsx scripts/gl05bh-supplier-refund-reconciliation-pg18-qa.mjs`

The initial local QA checkout had a dangling third-party `node_modules` symlink after earlier worktree cleanup. Installed its own exact package-lock dependencies with `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline`; neither Production image nor its dependencies were changed.

## Go-Live admission boundary

This closes a missing **negative receipt-integrity regression**, not GL05's finance evidence barrier. Live bounded read-only GL05BL audit still reports zero merchant supplier receipts/payables, AP mappings and source-linked journals. Owner-approved chart-account policy, a real source receipt and bank-payment attestation are external prerequisites. A synthetic tampered/repaired journal does not count as real bank settlement or authorize enabling any private posting engine. Full financial posting remains **NO_GO**.
