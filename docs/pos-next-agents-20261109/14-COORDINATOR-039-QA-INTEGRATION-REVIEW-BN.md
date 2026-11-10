# A00 Coordinator — 039 Supplier Paid Return Independent QA Integration Review

**Date:** 2026-11-10 (Asia/Dhaka)
**Repository:** rahmatullahboss/ozzyl-billing-saas
**Frozen implementation source:** `88ea632f6ffa75bb82cb19d555636da14d861ba4`.
**Agent01 completed QA branch:** `task/pos-agent01-039-full-regression-20261110` at `eaed5a990027ca3fa7624979cc335e4057dc0e45`.
**Agent02 completed QA branch:** `task/pos-agent02-039-historical-security-qa-20261110` at `01902259228ff791aa8b948371c863b89e143f22`.
**Coordinator non-production integration branch:** `integration/pos-039-qa-reviewed-20261110`.

## Evidence checked against actual GitHub branches
- Agent01 changes: QA-only test/harness/report, 6 files; no app runtime, migration SQL or manifest.
- Agent02 changes: QA-only harness and report, 2 files; no app runtime, migration SQL or manifest.
- GitHub compares for both are strictly ahead of exact pinned implementation source. Agent01 fixed stale QA assertions that assumed 038 was the final migration; it did not weaken actual payout security assertions. Supplier browser test gained recorded-only disclaimer and browser history/refresh assertions.
- Agent01's documented executed matrix dynamically discovered 71 native test files, 266 cases (**261 PASS / 0 FAIL / 5 opt-in SKIP**) and 44 browser spec files, 81 cases (**81 PASS / 0 FAIL / 0 SKIP**). The five original SKIPs remain visible; extra opt-in tests were executed separately without relabeling the original SKIPs. The report documents first-run native stale assertion failures, corrected/rerun, and no new browser test failure.
- Agent02's documented historical/security work: 35 migrations clean applied, replay 35 skipped; populated 038->039 upgrade **1 applied, 34 skipped**, replay 35 skipped, 20 historical table fingerprints stable and backfill of 2 validated older returns; 13 named independent adversarial/history/security groups PASS. Targeted Fastify/PG integration 66 PASS and Chrome 2 specs PASS (agent reports).
- No evidence in these reports establishes authorized restored-production-copy migration or encrypted full DB+private media recovery. These gates remain BLOCKED.

## Independent coordinator reproduction
The coordinator created a separate detached local review worktree at the exact Agent02 QA branch head, with local Node dependencies. Executed:

`flock -n /data/pos/.pos-next-pg18-heavy-qa.lock node --import tsx scripts/verify-agent02-039-historical-security.mjs`

**Exit 0, 13/13 named groups PASS**, including:
- populated 038 historical source, five distinct fail-closed corruption/checksum probes;
- successful 038->039 upgrade and ledger replay with preserved source fingerprints;
- four 039 FORCE RLS tables/composite FKs/app-role restrictions/038 executor isolation;
- split unpaid/partial/full AP and exact refund receivable, forged allocation/cross-tenant and duplicate note denial, concurrent refund receipt cap;
- concurrent HTTP supplier payment/return serialization, no synthetic bank/expense/cash side effects;
- `AGENT02_039_TASK_DB_DROPPED` cleanup proof.

Coordinator then merged Agent02 and Agent01 QA-only branches into `integration/pos-039-qa-reviewed-20261110` using two separate non-FF merge commits, **no conflicts**. On this merged QA branch independently ran:
- `npm run typecheck` — PASS.
- `npm run build` — PASS (existing 500 kB Vite chunk warning only).
- `node --import tsx --test tests/cash-refund-payout-contract.test.ts tests/pos-next-migration-collision.test.ts tests/supplier-paid-return-money.test.ts tests/supplier-return-credit.test.ts` — **29 PASS / 0 FAIL / 0 SKIP**.

The original Agent02 script checks its exact standalone QA branch file delta and intentionally fail-closes after other agents' new files are merged. Its complete historical run is verified on its own pinned branch; do not weaken that freeze to claim the script ran on the merged candidate. The coordinator did **not** independently rerun the full 266 native / 81 browser case matrix on the merged branch; their accepted evidence is from the Agent01 exact-source QA run.

## Coordinator decision
**Agent01 QA handoff ACCEPTED FOR REVIEW INTEGRATION. Agent02 independent historical/security QA handoff ACCEPTED FOR REVIEW INTEGRATION.** This is not a production GO or approval for a live migration.

## Remaining gates
1. **Blocker:** authorized sanitized restored real production-like snapshot with actual persistent migration ledger 038/039 state and exact checksum reconciliation. Never rewrite an applied 038/039 file. If old 038 checksum is present in any persistent DB, require coordinator-approved additive remediation.
2. **Blocker:** independently restored encrypted full PostgreSQL backup plus private media/R2 objects with hash/metadata reconciliation.
3. **Pending:** integrate/reconcile Agent04's independent pure BigInt supplier return planner `task/pos-agent04-supplier-domain-logic-20261110` versus the currently implemented 039 helper/SQL constraints. Stronger invalid historical aggregate invariants cannot be silently dropped or cherry-picked.
4. **Pending:** real merchant physical cash drawer, thermal/label printer and scanner UAT with signed evidence and source-specific financial reconciliation.
5. Full release-candidate final exact-SHA regression after any code/invariant changes, dedicated 038 executor secret provisioning, least-privilege and operational check; only A00 controls merge to main and production release.

**Final verdict: LOCAL SYNTHETIC QA PASS / REVIEW INTEGRATION ACCEPT / PRODUCTION RELEASE HOLD.**
