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
- Local typecheck after the change: exit 0. No production writes. Current Main integration and canonical migration assignment remain outstanding.
