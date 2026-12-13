# Duty roster — pcare local integration (2026-12-13)

Candidate ee9d9302 merged locally with Main 9fc8e2ac in isolated worktree /data/pos/pos-hr-roster-local-20261213. Owner-only API and account settings panel registered. SQL318 adds append-only roster revisions, FORCE RLS, independent NOLOGIN writer group; generic app SELECT only and existing Leave writer denied INSERT. The new server-only HR_ROSTER_DATABASE_URL uses the existing DSN isolation guard, disallows other privileged credentials, checks exact role membership and permissions on each transaction, rechecks live Owner session and subscription immediately before COMMIT. Employee update, Leave and roster operations share normalized employee advisory lock. No automatic retry after unknown commit. Current roster rows and revision history retained, adjacent overnight overlaps rejected. User/employee foreign keys retain candidate RESTRICT behavior for audit; account/employee deletion lifecycle is not added here. No attendance, leave, payroll or ledger posting. Owner-only permissions retained; no new Manager/employee self-service role.

UI: day and seven-day plans, preset/custom times, OFF, revisions, read-only attendance/approved-leave comparisons. Shop remount isolates state; exact save acknowledgement and fresh readback match request/employee/date/revision/shift. Comparisons are start-date only and bounded; not work hours, leave entitlement or automatic payroll.

Actual local evidence:
- PG18 real isolated writer, no temporary generic INSERT grant: 304/304 canonical migration ledger, replay 0 applied/304 skipped, repository and real Fastify HTTP PASS; overnight overlap concurrency, exact idempotency, stale revision, cross-shop access, expired/revoked session, disabled subscription, mixed Leave-role rejection 503 and recovery.
- 68/68 focused unit and governance tests PASS.
- Chromium mocked-HTTP fixture at 360px 2/2 PASS (day save, weekly readback, leave/attendance review, tenant switch).
- TypeScript exit 0.
- Existing Leave API rerun PASS at 304 canonical receipts, SQL317 historical fixture now forward-compatible with later migration suffix. Prior live Leave release unaffected.
- SQL318 number is local candidate until final refreshed Main admission. New independent roster-only login and sealed secret must be provisioned before coordinated schema/image release. No production data or credentials changed in this worktree. No live deployment claimed.
