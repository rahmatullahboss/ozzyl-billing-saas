# A00 Coordinator — Agent02 QA + Agent03 038 Combined Candidate Review

Date: 2026-11-09, Asia/Dhaka.
Base: `fb97c1e73182af7f1d0ae68a7befb9d2ac870d93` (G01/G04/G03 migration-collision resolved with canonical label 031).
Agent02 QA task commit: `1922a485d6ee215660ffbc64de4d165d54372512`.
Agent03 task branch: `task/pos-agent03-drawer-refund-evidence-20261109` (new forward 038 physical cash refund evidence).
First independent Agent02 review commit: `35d86f2`, branch `integration/pos-agent02-reviewed-20261109`.
This combined branch: `integration/pos-g03-038-qa-review-20261109`. The exact final merge SHA is recorded by GitHub separately, not by an assumed branch name.

## Scope and immutable history
Combined branch merges Agent02's synthetic-rehearsal tool/documentation with Agent03's forward-only `038_physical_cash_refund_evidence.sql`, Owner API, UI and tests. Canonical `031_label_print_preferences.sql` and already numbered 032–037 remain unchanged.
- Agent02 script `verify-pos-migration-rehearsal.mjs` is **explicitly frozen to the 33-file/037 source SHA** and must continue to fail closed when invoked on a new 038 branch; do not weaken its guard or advertise its old run as 038 certification.
- Agent03 refund_records remain recorded-only, and physical CASH payout is a separate Owner-confirmed event. No implicit cash/bank/expense movement from refund records.

## Independent coordinator execution against combined working tree
1. `node --import tsx scripts/verify-purchase-receiving-qa.mjs`:
   - Disposable PostgreSQL 18 clean migrations **34 applied**, replay **0 applied / 34 skipped**, disposable database dropped.
   - Local tests **51 PASS / 0 FAIL / 2 SKIP** out of 53; two opt-in suites not part of that runner.
2. `node --import tsx --test tests/pos-next-migration-collision.test.ts tests/cash-refund-payout-contract.test.ts`: **8 PASS / 0 FAIL / 0 SKIP**.
3. `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts`: **PASS**, TypeScript, build, stock guard 8/8, operations 18/18, isolated DB.
4. Browser batches **4 (cash shift)** and **17 (label print)**: **4 spec files PASS**, isolated test DBs.

Agent02 separate original frozen `fb97c1e` synthetic 27->33 upgrade: independently reproduced 7/7 checks, 27 recorded/6 applied, 33 skipped on replay, as documented in `10-COORDINATOR-AGENT02-REVIEW-BN.md`. This does NOT test 038 historical-data upgrade.

## SECURITY REVIEW BLOCKER — DO NOT RELEASE
SQL `038_physical_cash_refund_evidence.sql` exposes a `SECURITY DEFINER` function:
`confirm_physical_cash_refund(p_shop,p_refund,p_shift,p_actor,p_amount,p_reason,p_reference)`.
It grants `EXECUTE` to shared runtime role `ozzyl_app`. Inside the function, the actor check is based on the *caller-supplied* `p_actor`, not an independently trusted request identity. The shop check uses `app.shop_id` transaction configuration (settable in SQL by that DB role). Therefore a generic SQL execution path under shared app credentials can attempt an Owner-impersonated confirmation using a known/guessed Owner UUID, bypassing the HTTP Owner authentication gate. Agent03 test code calls the same function directly using app credentials, confirming it is accessible. Existing negative INSERT/RLS tests do NOT prove this privilege boundary is secure.

Required Agent03 correction BEFORE a release-ready integration:
- Enforce genuinely trusted DB-side calling privilege or actor identity, preventing generic app-role arbitrary SQL from invoking cash payout as someone else. A separate least-privileged auth-verified action role/connection, cryptographically bound server-issued authorization, or equivalent defensible design may be proposed; do not treat another caller-writable GUC as proof.
- Make direct forgery SQL tests **fail**, while owner-approved HTTP payout, retries, immutability, tenant isolation and transaction rollback stay PASS.
- Do not rewrite migration 038 if it has already been treated as applied in any persistent environment; check deployment status and use additive migration if necessary. No production migrations now.
- Return focused branch SHA, commands/evidence and a precise security-boundary explanation for coordinator to review.

## Release decision
**INTEGRATION QA PASS / SECURITY HOLD / PRODUCTION NO-GO.**
Pending independent full browser/native finance suites, authorized restored production-data 031->038 upgrade, encrypted offsite DB+private media independent recovery, device/merchant UAT, source/function privilege review and post-fix test replay. No main merge or deployment in this review.
