# Agent 02 — Post-reconciliation PostgreSQL Rehearsal, RELEASE HOLD

**A00 coordinator assignment, 2026-11-09**. This is a QA/rehearsal-only follow-up. No schema edits, main merge or deployment.

Exact frozen fully integrated SHA: `fb97c1e73182af7f1d0ae68a7befb9d2ac870d93`. GitHub branch `freeze/pos-g03-agent03-base-20261109`. Corrected, full-runtime candidate preserved `031_label_print_preferences.sql` from live main, then new migration files **032–037**. Current main `ab8df8bcef2692f4a9b188c126c77ea268686410`. Agent03's new 038 may later require a second rehearsal AFTER the code is reviewed/integrated.

Tasks:
1. Rehearse the exact frozen code's 33-migration clean application and repeat skipped ledger, checksum, composite FK, FORCE RLS, grants, immutable evidence/actor restrictions. Verify `031_label_print_preferences.sql` canonical digest and data preservation.
2. More important: **actual upgrade** from an approved SANITIZED/RESTORED production-like copy containing applied label 031, invoices, supplier draft and historical refund/expense records. If no authorized real copy exists, mark this release gate BLOCKED (a synthetic clean DB is insufficient). Never access or mutate production by default.
3. Check source row counts/pre-post, cashier/source matching, exact money, refunds, stock, tenant isolation, active drawer migration, prefix checks and failure/recovery; no double credit or duplicate event.
4. Independent encrypted DB+private media restore evidence only from an explicitly authorized artifact and isolated target. Missing credentials/media/sample = BLOCKED, not PASS.
5. Deliver `docs/pos-next-agents-20261109/agent02-post-freeze-results.md`, exact commands and source SHA, PASS/FAIL/SKIP and minimal reproducer of defects. Use a separate task branch `task/pos-agent02-post-freeze-rehearsal-20261109`, no changes to app runtime/migrations/manifests.
6. Do not run concurrent heavy QA against Agent03's reserved local test workspace. All production and release gates remain coordinator-owned. Report in Bangla.


## Coordinator protocol
This file is the direct assignment for Agent 02. The agent owns execution and reporting, not integration. Any task result must include tested code SHA, branch, machine-verifiable evidence and explicit blockers. Coordinator alone merges or deploys.
