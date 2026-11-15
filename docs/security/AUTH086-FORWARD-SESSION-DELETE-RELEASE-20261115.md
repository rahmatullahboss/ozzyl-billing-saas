# Ozzyl Billing — Auth P0 086 forward-only release evidence (2026-11-15)

**Current production status (15 November 2026): APPLIED.** SQL086 ran successfully in the canonical 62→72 transactional migration on the same VPS; post-migration live read-only ACL found generic `ozzyl_app` sessions DELETE **false**, protected Auth Control sessions DELETE **true** and schema migration 086 recorded once. App-only Docker image `e6ba1c08` is healthy. See [actual production cutover evidence](../A00-20261115-PRODUCTION-CUTOVER-EVIDENCE-BN.md). Below are the historical pre-release design and checks.

## Why 086 exists

On the production VPS, the authorized non-CI read-only effective ACL audit observed **62** installed migrations (including independently installed Barcode 080), with `ozzyl_app` still holding table-level `DELETE` on `public.sessions`. The current production application Docker configuration contains **three distinct connection identities**: `ozzyl_app`, `ozzyl_auth_session_login`, and `ozzyl_auth_control_login`. Read-only PostgreSQL role evidence proved that the latter two are separate, properly assigned to their respective `NOLOGIN` groups, have no cross-inheritance and generic app has no membership in either.

A compromised generic app DB credential must not revoke/logout arbitrary other sessions, even if it can read tenant-scoped sessions. Auth Control must retain its legitimate authenticated logout, password-reset and staff-revocation DELETE capability.

## Approved source design pending release review

- `sql/086_auth_session_delete_lockdown.sql` preserves the reviewed unnumbered P0 patch, with only metadata/header updates. It checks preexisting Auth Control and session-writer role attributes and grants, then **REVOKE DELETE ON public.sessions FROM PUBLIC,ozzyl_app** in the canonical transaction; verifies owner/controller still can remove sessions, while ordinary app cannot INSERT, UPDATE, DELETE, TRUNCATE or inherit protected roles. All session rows retained.
- Canonical manifest grows **71→72**; registered 086 after 085. Immutable historical 001–085 names/checksums unchanged. G12's 070 and G10's 079 remain reserved and unregistered.
- CP88 and G20 exact lineage, source checks and restored candidate expectations grow to **72**, with current production archived 62-row history requiring **10** forward migrations (if the live ledger is still 62). Never confuse rehearsal on copied records with a production deployment.
- The older unnumbered SQL candidate is kept as a historical reference, not executed again after canonical 086. Auth QA uses actual canonical migration/ACL.
- **Evidence:** targeted independent real PostgreSQL 18 Auth ACL matrix PASS (11 positives and 105 denials, 116/116); current production read-only role and identity inspection PASS. Additional source-lineage and policy tests were run only when changed; full 900+ retail suite not repeated.

## Production migration/rollback gate

1. Re-read live migration ledger/immutable checksums and actual Auth LOGIN membership; ensure latest source exact SHA and 086 not already applied under another checksum. If mismatch, HOLD and use new forward-only repair—never rewrite old SQL.
2. Reuse the last **automatically scheduled**, valid encrypted production DB+private-media R2 backup and independently restored copy of **this exact 72-file source**; no development or routine pre-deploy manual backup gate. Verify 62→72, replay 0, preserved sessions, financial metrics, FORCE RLS, private media disk bytes/SHA256 and authorization role attributes. If scheduled evidence is expired or the live state/recovery contract has materially changed, HOLD the *live* cutover and repair scheduled operations as a separate incident; continue development without repeating backup QA.
3. Deploy exact approved runtime with already-separated Auth Session and Auth Control credentials, then forward-migrate under controlled maintenance window. No broad role change, no new Google/client token. Verify login, logout, reset, invite and revocation using production-safe test accounts, plus receipts/stock smoke and actual live effective ACL readback.
4. Schema permission revocation is forward-only; failback should use the previous compatible app image only when its login/logout paths work with the restricted roles. **Never restore the insecure generic session DELETE grant as a rollback shortcut.**

**Feature scope:** This Auth security migration does not authorize Domain/Pathao/Cloudflare SaaS activation, payment capture, payouts, campaigns, G10/G12 or independent merchant DNS/TLS setup. The same VPS remains the Billing origin. Current merchant custom-domain Cloudflare credentials, SaaS zone and CNAME target are not available in the active production container; feature remains fail-closed until real edge provisioning proof and separate release approval.
