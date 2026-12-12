# HR-01 — pcare local verification (2026-12-12)

Base candidate `c387c7d678319fa4ece1dd1338137bf6c35ff081`; local task branch `task/hr-leave-local-validation-20261212`; isolated worktree `/data/pos/pos-hr-leave-local-qa-20261212`. Owner directs implementation/testing through POS connector on this local host.

Host diagnostic: Linux, hostname pcare; inherited generic CI=true, no local CI settings. Existing unchanged guard passed with OZZYL_LOCAL_CI=1 OZZYL_LOCAL_CI_HOST=pcare. No host/guard changes, no hosted runner. Offline npm ci installed 333 packages using cached dependencies. PG fixtures deliberately reject generic CI even on pcare, so the disposable commands used env -u CI only after actual host and existing local guard were confirmed; no external DB target.

| Local command / evidence | Result |
|---|---|
| node --import tsx --test tests/hr-approved-leave-usage.test.ts tests/hr-leave-acknowledgement.test.ts tests/hr-leave-decision-writer-config.test.ts tests/hr-leave-decision.test.ts tests/hr-leave-schema.test.ts | 35/35 PASS before and after type-only fix |
| npm run typecheck | initial TS7053 at shared/hr-approved-leave-usage.ts:63; fixed readonly-array narrowing locally, rerun exit 0 |
| node --import tsx scripts/hr-leave-api-pg18-qa.mjs | exit 0, HR_LEAVE_API_PG18_PASS, 296 migration receipts |
| node --import tsx scripts/hr-leave-pg18-qa.mjs | exit 0, HR_LEAVE_PG18_PASS, 296 migration receipts |

The PG tests were run after the local type-only fix on new disposable loopback PG18 fixtures; both scripts applied the unnumbered HR candidate SQL after the canonical 296 baseline. No Production DB/credential change. This does NOT certify current Main's newer migrations, browser integration, the terminal approver deletion FK behavior, actual restricted production login provisioning or a live release. A00 coordinates current Main and migration namespace before merge. This worktree and evidence are retained for local integration. No remote push or deployment on this turn.

## Local continuation — employee eligibility at decision time
- Actual candidate AccountSettings mounts HrLeavePanel for Owner, keyed by shop. Browser execution still pending.
- Existing employee update and leave approval now share the same transaction advisory lock, canonicalizing UUID text before hashing. New APPROVED decisions revalidate active status and joining date after acquiring that lock. Existing terminal replay is preserved. Restricted writer reads only two additional eligibility columns; no employee mutation grant. This shared lock coordinates application writers, not arbitrary direct SQL changing employee status.
- The disposable API fixture verifies inactive employee and changed join-date rejection (409), PENDING audit evidence unchanged, terminal replay, and successful approval after restoring eligibility.
- Local PG18 API: initial fixture startup timed out (exit 1 at assert.ok(client)); fresh rerun exit 0, MIGRATION_PASS 296/296, HR_LEAVE_EMPLOYEE_ELIGIBILITY_PASS and HR_LEAVE_API_PG18_PASS.
- Local typecheck after the change: exit 0. No production writes. Current Main integration and canonical migration assignment remain outstanding (superseded by the local Main integration below).

## Combined Main candidate — 12 December
- Merged refreshed origin/main `15eddfd66aa33addd5b88e32452128bb56ed75d4` locally without conflicts into the task worktree, no remote Main mutation.
- Added immutable `decision_actor_snapshot` to the unnumbered exclusion/evidence candidate. Under migration lock, valid historical terminal actor UUIDs are copied exactly. New decisions snapshot their actor. The existing nullable decided_by FK may clear only after the referenced user disappears; status, timestamp and snapshot remain immutable. Actual disposable SQL tests confirmed direct attempts to clear a still-existing actor or change the snapshot are rejected, and synthetic user deletion preserves the original UUID, timestamp and status. This is internal audit retention, not an exposed new user field. Previously missing legacy actor evidence still holds admission.
- PostgreSQL API fixture exit 0: 301 canonical migrations, HR_LEAVE_EMPLOYEE_ELIGIBILITY_PASS, HR_LEAVE_ACTOR_RETENTION_PASS, HR_LEAVE_API_PG18_PASS. Repository fixture exit 0: 301 canonical migrations, HR_LEAVE_PG18_PASS. Both apply unnumbered candidates separately; this is not a canonical numbered rollout.
- Chromium synthetic HTTP fixture at 360px: initially 1/3 passed; two tests timed out at getByLabel for nested selects. Corrected test locators to accessible combobox roles, rerun **3/3 PASS**: create/approve/usage, wrong-tenant creation acknowledgement, delayed old-shop response. Actual component with synthetic API, not live merchant acceptance.
- Combined TypeScript exit 0. Focused HR unit/schema tests (including employee schema) **43/43 PASS**.
- Compose app now forwards optional BILLING_HR_LEAVE_DECISION_DATABASE_URL into HR_LEAVE_DECISION_DATABASE_URL; no real credential read or changed. Before coordinated release A00 must reserve forward migration number(s), ensure btree_gist/authorized cross-tenant census, install schema and restricted role with an owner-provisioned isolated login, wire its secret, and verify actual image/schema startup and approval. Do not merge this runtime into an auto-deployed Main without that coordinated readiness. No production modification or deployment.

## Canonical SQL316 local release candidate
Refreshed Main remains `15eddfd66aa33addd5b88e32452128bb56ed75d4` (through SQL315). Combined the two unnumbered SQL candidates into one forward-only `316_hr_leave_decision_integrity.sql` and appended it to the manifest on the isolated branch. Former candidate SQL files are superseded and removed; historical documents refer to their original names. This number is reserved only in this candidate until final Main integration; refresh Main before merge.
- Actual local API fixture: canonical 301 historical migration receipts, legacy evidence/overlap admission failures, clean canonical upgrade applied 1/skipped 301 = 302; second migrate applied 0/skipped 302. SHA256 receipt asserted against SQL316. HR_LEAVE_EMPLOYEE_ELIGIBILITY_PASS, HR_LEAVE_ACTOR_RETENTION_PASS, HR_LEAVE_API_PG18_PASS.
- Actual local repository fixture: fresh canonical 302/302; rerun 0 applied/302 skipped, HR_LEAVE_PG18_PASS.
- Focused HR + migration manifest/CP80 tests: initially 53/54 (old CP80 test incorrectly required exactly 87 manifest files, already stale on 301-file Main). Restricted historical equality and non-destructive SQL checks to the original 87-file CP80 prefix; preserve whole-manifest sorted/unique namespace checks. Rerun 54/54 PASS. TypeScript exit 0. Prior 3/3 browser evidence reused, UI unchanged.
- Production read-only check: running `ozzyl-billing-app-1` healthy; HR_LEAVE_DECISION_DATABASE_URL **absent**, only presence boolean inspected. No production credential, schema, data or container change. Release remains HOLD until independent restricted LOGIN and secret mapping are present and atomic migration/image rollout is coordinated. No fallback to ordinary app credential. No new migration-number claim on remote Main.
