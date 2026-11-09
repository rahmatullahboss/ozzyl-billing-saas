# A00 Master Coordinator — Agent 02 independent QA review

Date: 2026-11-09 Asia/Dhaka.
Repository: rahmatullahboss/ozzyl-billing-saas
Frozen application source: `fb97c1e73182af7f1d0ae68a7befb9d2ac870d93`.
Agent 02 QA handoff SHA: `1922a485d6ee215660ffbc64de4d165d54372512`.
Review integration branch: `integration/pos-agent02-reviewed-20261109`.
Scope: **QA-only** review and incorporation. No feature runtime, SQL migration, main or deployment changes.

## Reviewer scope validation
Comparison `fb97c1e..1922a485` contains exactly three **ADDED** files:
- `docs/pos-next-agents-20261109/AGENT02-DIRECT-ASSIGNMENT-20261109.md`
- `docs/pos-next-agents-20261109/agent02-post-freeze-results.md`
- `scripts/verify-pos-migration-rehearsal.mjs`
No financial runtime, migration SQL, manifest or app role changes.

## Reproduced locally by coordinator
Against local isolated PostgreSQL 18 (127.0.0.1:55492):
- `node --import tsx --test tests/pos-next-migration-collision.test.ts tests/migration-manifest.test.ts`: **7/7 PASS, 0 FAIL, 0 SKIP**.
- `node --import tsx scripts/verify-pos-migration-rehearsal.mjs`: **7/7 named synthetic upgrade checks PASS** with new disposable database.
  - Start with real migration SQL files 1–27 applied, including canonical deployed `031_label_print_preferences.sql`, populate two shops, historical invoices/refunds/expenses/PO data.
  - Upgrade **6 applied / 27 skipped**; second replay **0 applied / 33 skipped**.
  - Existing 11 table row digests, invoice/payment/refund/expense amount totals, and saved label preferences unchanged. No fabricated stock, payable or drawer event.
  - Seven newly created RLS tables, five composite FKs, app grants, four indexes, three triggers PASS.
  - Two-shop role-scope isolation, source/cashier negative events, checksum corruption failure and missing-prefix failure all PASS.
  - Cleanup returned `TASK_DISPOSABLE_DB_DROPPED`.
- The harness fail-closes on unexpected branch source file modifications, owner/app roles, PG18 version and local-only approved DB port. No production DB read or write.

## QA-only review verdict
**ACCEPT / INTEGRATE TO REVIEW BRANCH ONLY**. This validates the Agent02 synthetic migration rehearsal artifact, not runtime or release readiness. Do NOT merge this documentation/harness to production main as a shortcut for wider dependent G01/G03 release. The hardcoded freeze guard intentionally prevents this exact script from passing with Agent03 038 in the combined branch; a **new 038-aware, fail-closed rehearsal** must be built against the final coordinator-frozen combined SHA, not by relaxing source safety checks.

## Remaining release gates
- Approved sanitized **restored production-like** database (non-empty legacy stock and real ledger) upgrade is BLOCKED.
- Independent encrypted R2 full DB **and private media** restore and object/metadata verification BLOCKED.
- Agent03 038 independent financial/security review not yet approved.
- Full browser and native finance QA, physical merchant drawer/printer/scanner UAT remain OPEN.
- No production mutation, live migration, main merge, release GO or deployment.

## Security finding for Agent03 (outside Agent02 reviewed scope)
Source `sql/038_physical_cash_refund_evidence.sql` grants `EXECUTE` on `SECURITY DEFINER confirm_physical_cash_refund(...p_actor...)` to generic application role. Its Owner validation trusts the **p_actor UUID supplied by the caller**, and `app.shop_id` is a transaction GUC writable by the role. This may allow SQL-level invocation with a known active Owner ID if arbitrary DB calls reach app role; existing route Owner authentication does not cryptographically bind direct DB calls. Agent03 report acknowledges the trust boundary. Coordinator must obtain a securely bounded call path (e.g. DB-side verified actor context plus least-privilege dedicated access), test unauthorized direct invocation, and independently review before production GO. No severity claim beyond this verifiable trust-boundary defect; G03 release remains HOLD.
