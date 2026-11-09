# Agent 02 — Post-freeze PostgreSQL 18 Rehearsal

**তারিখ:** 2026-11-09 (Asia/Dhaka)  
**Repository:** rahmatullahboss/ozzyl-billing-saas  
**Coordinator frozen application/schema SHA:** fb97c1e73182af7f1d0ae68a7befb9d2ac870d93  
**QA task branch:** task/pos-agent02-post-freeze-rehearsal-20261109  
**Tested task-owned harness commit:** 4470db0128db365fbb857e4bd0f59072d412ac31 (frozen source plus one new harness only)  
**Current main at assignment:** ab8df8bcef2692f4a9b188c126c77ea268686410  
**Verdict: LOCAL PASS; RELEASE HOLD / NO-GO.** Neither restored production-like data copy nor encrypted DB+private media recovery has been certified.

## A. Identity and migration ordering

The frozen fully integrated code contains exactly **33 migrations**. The deployed canonical 031_label_print_preferences.sql was preserved, followed by six additive forward migrations:

| Sequence | Frozen file |
|---|---|
| 031 | 031_label_print_preferences.sql (historically deployed) |
| 032 | 032_purchase_goods_receiving.sql |
| 033 | 033_purchase_supplier_payables.sql |
| 034 | 034_walkin_full_paid_policy.sql |
| 035 | 035_purchase_supplier_returns.sql |
| 036 | 036_cashier_drawer_shifts.sql |
| 037 | 037_cash_drawer_source_guard.sql |

Canonical 031 SQL SHA-256: **b165ddf4278745367f0c436a2b120d2ea6aa99c9d886286b7bdf361d7515290a**. This SHA-256 was checked against the exact file content and seeded synthetic migration ledger. No original historical SQL, app runtime or migration manifest changed.

Local QA checkout: /data/pos/ozzyl-billing-agent02-post-freeze-qa-20261109 (separate from Agent03). PostgreSQL 18, strictly approved local loopback 127.0.0.1:55492, unique ozzyl_r08_qa_<16 hex> disposable databases, distinct ozzyl_owner and ozzyl_app roles. Test harness refuses incorrect host, role, port, production mode or PostgreSQL major version. Shared dependencies reused with a local symlink, no second installation.

## B. Executed local commands

Run from the task-owned local checkout. The first two commands were tested on **exact frozen source**; the third runs the new task-only script commit, which guards against any changed runtime/schema file relative to frozen SHA.

~~~bash
node --import tsx --test tests/pos-next-migration-collision.test.ts tests/migration-manifest.test.ts
node --import tsx scripts/verify-purchase-receiving-qa.mjs
node --import tsx scripts/verify-pos-migration-rehearsal.mjs
~~~

| Test or evidence gate | Actual result | Scope |
|---|---|---|
| Migration prefix/collision/source contract | **7 PASS / 0 FAIL / 0 SKIP** | Exact frozen SHA |
| Fresh clean PostgreSQL migration | **33 applied, 0 skipped, 33 ledger** | Fresh task-owned disposable DB |
| Clean migration replay | **0 applied, 33 skipped, 33 ledger** | Same fresh disposable DB |
| G01/G03 integration and API | **27 PASS / 0 FAIL / 0 SKIP** | Supplier receipt/AP/return, shift/source guards, tenant/actor tests |
| Synthetic 031-applied schema upgrade | **6 applied, 27 skipped, 33 ledger** | Pre-seeded separate disposable DB |
| Synthetic upgrade replay | **0 applied, 33 skipped, 33 ledger** | Same separate disposable DB |
| Historical record/fingerprint preservation | **PASS** | 11 tables, money aggregates and saved label prefs |
| New table FORCE RLS / role grants | **PASS** | Seven forced-RLS tables, six immutable evidence tables |
| Composite FKs / unique indexes / drawer triggers | **PASS** | Five child FK tables, four indexes, three triggers |
| App role tenant isolation | **PASS** | Two synthetic shops; unscoped query sees zero invoices |
| Cash source, actor, recorded-only refund denial | **PASS** | One legitimate event, duplicate/wrong actor/refund rejected |
| Checksum and history-gap failure/recovery | **PASS** | Deliberately corrupted disposable migration ledger, restored safely |
| Random QA DB cleanup | **PASS** | Both test runners emitted successful task-owned DB drop confirmations |
| Authorized restored production-like snapshot migration | **BLOCKED** | No independently authorized sanitized source artifact supplied |
| Encrypted independent DB + private media restore | **BLOCKED** | No independently authorized backup/key/media sample supplied |
| Actual production ledger query | **NOT RUN** | Release report documents historical applied 031; no live access |
| Agent03 038+ integration | **NOT RUN** | 038 is not part of this frozen 33-file SHA |
| Full browser/native/merchant physical UAT | **NOT RUN** | Outside focused rehearsal |
| Review / merge / deployment | **NOT RUN** | Coordinator-only |

## C. Historical synthetic upgrade details

The new script **scripts/verify-pos-migration-rehearsal.mjs** creates a fresh random local database and applies **the actual first 27 migration SQL files** in their manifest order, recording their exact SHA-256. This reproduces a *synthetic* schema with 031 already applied; no production data or production snapshot was used.

It then inserts two synthetic shops and users, two invoices/lines/CASH payments, one recorded-only historical full refund, one partially settled expense and matching expense payment, one supplier, one DRAFT purchase order/line, two product records and nondefault saved label settings. Before/after checks compare ordered row fingerprints across eleven existing business/evidence tables and exact invoice, payment, refund and expense totals; shop label preferences are checked separately. **PASS**: all preserved.

The new receiving, receipt-line, payable, supplier payment, supplier return and cash drawer event tables remained empty immediately after the DDL upgrade. **Zero synthesized stock, payable, refund credit or physical cash events.** The script then explicitly inserts one valid CASH_SALE source-linked event into a new open cash shift, and tests invalid source/actor/recorded-refund cases.

**Important limitations:** The dataset has **no pre-existing historical stock-movement rows** and is small. It does NOT prove a sanctioned production-copy upgrade with actual high-volume invoicing, non-empty legacy stock, ledger surprises, long locks, full data lineage, R2 media objects or production-size performance. This is not a legitimate substitute for an approved restored production snapshot.

## D. Negative test minimal reproducers (all disposable)

1. Insert same (shop_id, invoice_payment_id) twice into cash_drawer_events: the second source is rejected with SQLSTATE **23505**, leaving only one valid event.
2. Attempt CASH_REFUND from a recorded-only historical refund without physical payout evidence: rejected **23514**.
3. Attempt CASH_TOPUP for shop A using a shop B owner identity: rejected **23514**.
4. Corrupt 031_label_print_preferences.sql ledger checksum to 64 zero characters then run migrator: **MIGRATION_CHECKSUM_MISMATCH**. Restore canonical digest and confirm clean no-op replay.
5. Delete recorded 033 while later ledger entries exist: **MIGRATION_HISTORY_GAP**. Restore correct 033 checksum, and confirm clean no-op replay.

No unexplained application/schema defect was found in these focused tests. Negative SQLSTATEs are **expected rejection evidence**, not unexpected failures.

## E. Machine-readable final test output

~~~json
{
  "status": "LOCAL_SYNTHETIC_UPGRADE_PASS",
  "sourceSha": "fb97c1e73182af7f1d0ae68a7befb9d2ac870d93",
  "qaBranchHead": "4470db0128db365fbb857e4bd0f59072d412ac31",
  "postgresMajor": 18,
  "checks": [
    "synthetic_031_applied_history",
    "upgrade_27_to_33_and_replay",
    "preserve_historical_rows_and_money",
    "schema_role_fk_rls_indexes_triggers",
    "two_tenant_app_rls_isolation",
    "cashier_refund_actor_guard_and_exactly_once_event",
    "checksum_prefix_fail_closed_and_recovery"
  ],
  "productionCopy": false,
  "offsiteEncryptedDbMediaRestore": false,
  "releaseGo": false,
  "taskDbDroppedInFinally": true
}
~~~

## F. Release HOLD handoff and future gates

- **BLOCKED, not PASS:** A separately authorized, sanitized, already restored production-like snapshot with applied 031, real migration ledger, existing stock/transactions, invoices/payment and expense/refund/supplier records. Rehearse 032–037 against it with pre/post data fingerprints, tenant/app-role cross-access, source attribution, financial integrity, duplicate prevention and observed migration timing. Do not query/fetch live production or backups by default.
- **BLOCKED, not PASS:** A separately authorized encrypted DB + private media backup and valid recovery inputs. Independently restore to a new task-owned target and reconcile DB metadata with private-media object hashes and linked counts. Never auto-fetch live R2 objects, secrets or keys.
- **HOLD:** Agent03 038 (if accepted) demands a new coordinator-approved frozen SHA and a **second** clean + restored-copy rehearsal, no rewriting already applied history.
- **HOLD:** Full regression/browser matrix, independent finance/security and operator recovery review, physical merchant cash drawer/printer UAT and coordinator release procedures.

**Ownership:** Only new scripts/verify-pos-migration-rehearsal.mjs and this documentation were added; no SQL, manifest, financial application or runtime edits. No production reads/writes, shared QA changes, main merge, PR, CI job, or deployment. Both randomly created QA databases were dropped. Task-owned QA checkout remains as non-production test material; do not remove anyone else's workspace.

**Final: REHEARSAL LOCAL PASS, RELEASE HOLD.**
