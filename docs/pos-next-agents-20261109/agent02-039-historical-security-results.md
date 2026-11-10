# Agent 02 — Independent PostgreSQL 18 Historical Migration & Security QA: 039

**তারিখ:** 10 November 2026, Asia/Dhaka  
**Project:** rahmatullahboss/ozzyl-billing-saas  
**EXACT tested immutable implementation SHA:** \`88ea632f6ffa75bb82cb19d555636da14d861ba4\`  
**Implementation source branch:** \`task/pos-agent04-paid-return-039-20261110\`  
**Agent02 task branch:** \`task/pos-agent02-039-historical-security-qa-20261110\`  
**Final successful independent harness implementation commit:** \`551aaa9e95f4602f4b6a4a34dc4a651741fd5a73\`  
**Decision:** **READY_FOR_COORDINATOR_REVIEW (LOCAL QA), RELEASE HOLD / NO PRODUCTION GO**.

## 1. Isolation, inputs and authority

- Frozen source-এ \`AGENTS.md\`, \`docs/50-ENGINEERING-GUARDRAILS-BN.md\`, \`docs/02-ARCHITECTURE-ADR.md\`, \`docs/03-DATABASE-TENANCY.md\` এবং Agent04-এর \`agent04-paid-return-039-implementation-QA-20261110.md\` পড়া হয়েছে।
- Agent01 ও Agent04-এর workspace/branches অক্ষত। পৃথক local worktree: \`/data/pos/ozzyl-billing-agent02-039-historical-qa-20261110\`। GitHub-first private task-branch commits; **no SQL, app runtime, manifest, package or Agent04 tests changed**.
- Local PostgreSQL 18 only: \`127.0.0.1:55492\`, expected dedicated owner \`ozzyl_owner\` / app \`ozzyl_app\`. Each runner creates a random \`ozzyl_r08_qa_<16 hex>\` database; the standard 039 runner also creates/drops its own ephemeral executor LOGIN. Never production, R2, shared QA database, externally authorized backups, or main.
- New independent script refuses different production/environment endpoint or branch with any non-Agent02 runtime/schema changes; the exact frozen SHA is checked before execution. Script: \`scripts/verify-agent02-039-historical-security.mjs\`.

## 2. Migration source SHA-256 and ledger identity

All three SQL bytes AND after-upgrade migration ledger digests matched:

| SQL file | Verified SHA-256 |
|---|---|
| \`031_label_print_preferences.sql\` | \`b165ddf4278745367f0c436a2b120d2ea6aa99c9d886286b7bdf361d7515290a\` |
| \`038_physical_cash_refund_evidence.sql\` | \`861bf493c9f9e6f99114c0b22056272ee5c93b2841988bb5aaeeaafec8eb3415\` |
| \`039_supplier_paid_return_receivables.sql\` | \`f665fd7d109bcaf35cdd756bbf0021a74a03c07e71f8983843cfe21708dbac55\` |

Migrations follow the 35-entry canonical manifest, not a fabricated contiguous filename count: the historical sequence deliberately excludes some unused numbers. All 001–038 files remain unchanged by this task.

**Warning:** the checks above concern **task-owned disposable databases**. No non-disposable 038/039 ledger was inspected. If any persistent ledger records an old 038 or another 039 checksum, A00 must reconcile it with a new forward migration; never silently edit or replay historical SQL.

## 3. Actual commands and PASS/FAIL/SKIP/BLOCKED

Commands run in the **separate local Agent02 checkout**, never via GitHub Actions/CI:

~~~bash
node --import tsx scripts/verify-supplier-paid-return-039.mjs
node --import tsx scripts/verify-agent02-039-historical-security.mjs
npm run build
POSNEXT04_BROWSER=1 node --import tsx scripts/verify-supplier-paid-return-039.mjs
npx tsc --noEmit
node --import tsx scripts/verify-agent02-039-historical-security.mjs
~~~

The independent script was also executed during development, with QA-only assertion corrections. Only **the final successful run** is certified; no failed draft run is counted as passing.

| Gate | PASS | FAIL | SKIP | Result/details |
|---|---:|---:|---:|---|
| Frozen source clean migrations through 039 | — | 0 | 0 | **35 applied, ledger=35** |
| Second migration on same disposable DB | — | 0 | 0 | **0 applied, 35 skipped** |
| Existing 039 Fastify/PG/Stock/Cash Refund suite | 66 | 0 | 0 | PASS; first and browser-mode runs both passed; **do not double-count 66** |
| Independent synthetic populated 038 -> 039 upgrade | — | 0 | 0 | **1 applied, 34 skipped; ledger=35** |
| Populated-upgrade replay | — | 0 | 0 | **0 applied, 35 skipped** |
| Independently authored adverse/historical checks | 13 groups | 0 | 0 | PASS; details §4–6 |
| TypeScript \`npx tsc --noEmit\` | — | 0 | 0 | PASS |
| \`npm run build\`: client + Fastify API | — | 0 | 0 | PASS; existing Vite 500KB chunk size warning, not build failure |
| Chrome browser tests | 2 specs | 0 | 0 | PASS: paid Supplier Return lifecycle and Supplier draft regression |
| Clean-up | 3 DB drops + 2 LOGIN drops | 0 | 0 | Both Agent04 runner invocations dropped owned DB+LOGIN; Agent02 harness dropped only its DB |
| Actual authorized restored production-copy migration | — | — | — | **BLOCKED** — no approved sanitized/rehydrated artifact or authorization |
| Independent encrypted DB + private R2 media restore | — | — | — | **BLOCKED** — no authorized artifact/key/media sample |
| Production/main release integration | — | — | — | **NOT RUN**, A00 only |
| Full hardware merchant physical UAT | — | — | — | **NOT RUN**, A00 release gate |

**Important:** the first command and browser command each ran the same 66 tests in separate disposable databases. This is not 132 unique tests. The Agent02 harness adds its own 13 **groups**, not 13 Node test-runner cases.

## 4. Populated historical database: exactly what was preserved

The independent harness first applies **exactly 34 actual SQL files (001–038)** in a single transaction, recording their SHA-256 in \`schema_migrations\`. It then creates two fictional shops and valid synthetic historical records. **No real customer, backup or production source is accessed.**

Synthetic historical shop A includes:

- Supplier A with a **1003-poisha** purchase, 10 received units, one payable, **400-poisha** previously recorded Supplier Payment, two old physical Supplier Returns (3 units=301, 2 units=201), matching two distinct stock counter-movements and updated on-hand inventory (5 units). This validates cumulative half-up rounding across multiple old return events.
- Separate **fully paid** 1000-poisha and **unpaid** 1000-poisha purchase/receipt/payable histories, ready for new post-039 returns.
- Three supplier payables, two immutable supplier payment rows, five historical stock movements, actual goods receiving, original receipt costs and references, two historical return rows.
- Existing historic invoice and invoice line, invoice payment, recorded-only customer refund, partially paid expense + expense payment, 031 label preferences and an OPEN cash shift. Shop B provides foreign tenant isolation.

Before applying \`039\`, the script fingerprints **20 existing business/history tables** and records original exact minor-unit sum snapshots for supplier payables, payments, credits, invoices, invoice payments, refunds, expenses and inventory.

- After 039: **all 20 historical table fingerprints and all exact-money aggregates matched byte-for-byte**.
- Legacy backfill inserted exactly **two** \`purchase_supplier_return_allocations\` with **AP offset equal to old return credit** and **receivable_minor=0**. These two old returns were proven unpaid/eligible by the 039 reconciliation gate.
- It did **not** synthesize a new receivable, Credit Note, Supplier Refund Receipt, Supplier Payment, stock movement, cash drawer event, expense, invoice or payout.
- Re-running migrator was a genuine **no-op**: 0 applied, 35 skipped.

**Limitations:** the fixture is realistic but **synthetic and small**, not a certified restored live dataset. It does not prove migration lock duration, production volume/dirty history, media integrity or actual RPO/RTO.

## 5. Intentional corruption: fail-closed and recovery evidence

Five independently injected failures in this **same disposable 038-applied** database:

| Injected corruption | Actual expected rejection |
|---|---|
| Missing/mismatched historical supplier stock counter-event | \`039 LEGACY_RECONCILIATION_REQUIRED: missing/mismatched physical stock event\` |
| Incorrect source per-line cumulative half-up credit | \`039 LEGACY_RECONCILIATION_REQUIRED: source line quantity/poisha mismatch\` |
| Historical return credit exceeds payable after payments | \`039 LEGACY_RECONCILIATION_REQUIRED: total old return credits exceed proven unpaid AP\` |
| Contradictory recorded Supplier Payment history | \`039 LEGACY_RECONCILIATION_REQUIRED: total old return credits exceed proven unpaid AP\` |
| Corrupt recorded 038 SQL checksum | \`MIGRATION_CHECKSUM_MISMATCH\` |

In **each** case the migrator failed with the original **34-entry prefix** preserved; the uncommitted 039 DDL table did not exist. After restoring only the artificial corruption, the same populated database upgraded **1/34** successfully and replayed **0/35**. This proves the isolated migration's transactional all-or-nothing behavior for these cases.

## 6. Security, exact money and independent adversarial SQL

### PostgreSQL metadata and privilege gates
- All **four new 039 tables** have \`ENABLE ROW LEVEL SECURITY\` **and** \`FORCE ROW LEVEL SECURITY\`.
- Every 039 tenant table has a \`(shop_id,...)\` composite source foreign key, and app grants are **SELECT/INSERT only**; no direct UPDATE/DELETE for \`ozzyl_app\`.
- Immutable UPDATE/DELETE triggers are installed on all four tables. **Actual owner-level** UPDATE/DELETE attempts on historical allocation and on recorded receipt produced **SQLSTATE 23514**. The protection did not depend only on missing app grants.
- The 038 executor group remains NOLOGIN/NOSUPERUSER/NOBYPASSRLS/NOCREATEROLE. \`ozzyl_app\` lacks both privileged refund-function EXECUTE grants; \`SET ROLE ozzyl_cash_refund_executor\` and direct forged \`confirm_physical_cash_refund(...OwnerUUID...)\` were rejected with SQLSTATE **42501**.

### Real forged and duplicate SQL
- Generic \`ozzyl_app\` attempted forged AP allocation for a source return, forged receivable amount, cross-shop Credit Note linkage and a claim insert not matching the authoritative allocation: **rejected**, including \`23514\` trigger and composite FK/RLS denials.
- A legitimate append-only credit note succeeded, but retry as a duplicate \`(shop_id,allocation_id,reference,status)\` was **23505**. Privileged or unprivileged historical edits were not permitted.
- Legitimate recorded-only refund receipt 120 against a 199 claim succeeded; 80 more than the remaining 79 was **23514**. A foreign-shop attempt with guessed claim identity failed.
- **Two concurrent app-role sessions** each attempted 150 against a single 200 claim: **exactly one succeeded**; the other failed \`23514\`; recorded total remained 150, not 300.

### Unpaid, partially paid and fully paid returns (exact minor units)
| Case | Return credit | AP offset | Refund receivable | Old supplier payments |
|---|---:|---:|---:|---|
| No prior payment | 200 | **200** | **0** | Unchanged |
| Partially paid (1003 original; 400 paid; 502 prior return offsets) | 300 | **101** | **199** | Unchanged |
| Fully paid 1000 | 200 | **0** | **200** | Unchanged |

AP offset never exceeds remaining unpaid payable. The original payment sum remains exactly **1400** across these three suppliers.

### Additional mixed-operation HTTP race
On the same new 1000-poisha payable, the harness fired **concurrent** Owner-authenticated Fastify requests:
- \`POST /purchase-payables/:id/payments\`: 850-poisha payment;
- \`POST /purchase-payables/:id/returns\`: physical return credit 500.

The witnessed ordering produced HTTP **201 + 201**, immutable **850 paid, 150 AP offset, 350 refund receivable**, and **one stock return event** (no duplicate), without negative AP. The inverse ordering is possible by design and the harness accepts only a consistent \`422 + 201\` result with \`0 paid, 500 AP offset, 0 claim\`, but **the witnessed run was the first ordering only**. This is one adversarial race scenario, **not exhaustive load/linearizability certification**.

### No false automatic financial posting
Before/after invariants show that app-created Credit Note and recorded-only Supplier Refund Receipt never changed original supplier payment rows, existing Cash Drawer events, invoice payment, refunds or Expense rows; no phantom supplier payment or bank transaction was made. \`bank_book\` and \`bank_book_entries\` tables were absent in this isolated POS schema, so an actual Bank Book integration cannot be certified from these tests; the expected outcome is **no automatic posting**.

## 7. Evidence stdout and cleanup

Final independent run:

~~~json
{
  "status": "AGENT02_039_LOCAL_HISTORICAL_SECURITY_PASS",
  "sourceSha": "88ea632f6ffa75bb82cb19d555636da14d861ba4",
  "testedCommit": "551aaa9e95f4602f4b6a4a34dc4a651741fd5a73",
  "checks": [
    "populated_historical_038_source",
    "missing_supplier_stock_counter_event_fails_closed",
    "incorrect_cumulative_half_up_fails_closed",
    "overcredited_legacy_return_fails_closed",
    "contradictory_historical_supplier_payment_fails_closed",
    "038_checksum_mismatch_fails_closed",
    "039_historical_ledger_digests_and_owner_immutable_trigger_rejections",
    "038_to_039_only_one_migration_replay_preserves_historical_data",
    "039_force_rls_fk_immutable_grants_and_038_executor_isolation",
    "unpaid_partially_paid_fully_paid_exact_ap_split",
    "forged_allocation_receivable_note_duplicate_cross_tenant_and_concurrent_receipts_denied",
    "concurrent_supplier_payment_vs_return_http_serialization",
    "no_implicit_cash_bank_expense_supplier_payment_mutation"
  ],
  "productionCopy": false,
  "encryptedDbMediaRestore": false,
  "releaseGo": false,
  "taskDbDroppedInFinally": true
}
~~~

On successful final run:
\`{"cleanup":"AGENT02_039_TASK_DB_DROPPED"}\`

Each standard 039 runner (normal and browser mode) additionally printed:
\`POSNEXT04_039_QA_DATABASE_DROPPED\`
\`POSNEXT04_039_QA_EXECUTOR_DROPPED\`

Thus each invocation created/dropped **only its own random QA database**, with the standard runner also dropping its **own temporary executor LOGIN**. Agent01/04 test workspaces and databases were not mutated or removed.

## 8. Release blockers and coordinator decision

1. **BLOCKED:** An **authorized sanitized/restored real production-like copy** containing actual 038-applied migration history, invoices, supplier returns/receipts/payments, stock and cash/evidence. No such artifact/approval was supplied. The strong synthetic rehearsal is **not** a substitute.
2. **BLOCKED:** Independently authorized encrypted DB + private R2 media archive/sample, separate decryption credentials, object-hash and metadata reconciliation. No recovery proof claimed.
3. **HOLD:** A00 must independently inspect **persistent 038 and 039 ledger state**, compare SHA256 immutability, reconcile combined SHA with other agents, perform full release regression/security/finance review and hardware merchant UAT before integration.
4. **NOT RUN:** Production DB, R2, backup, GitHub CI, PR, main merge, release deployment, live payment/bank transfer or real-world merchant cash payout.

**Changed files owned by Agent02:** \`scripts/verify-agent02-039-historical-security.mjs\` and \`docs/pos-next-agents-20261109/agent02-039-historical-security-results.md\`. The script is tests-only. **No app runtime, original migrations, manifest or Agent04 design/code changed.**

**Status:** **READY_FOR_COORDINATOR_REVIEW (local evidence only)**. **RELEASE HOLD** until the independent persistent-data and media recovery blockers are completed by A00-authorized operators.
