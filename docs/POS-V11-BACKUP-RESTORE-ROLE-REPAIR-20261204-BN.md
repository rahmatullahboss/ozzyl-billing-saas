# POS V11 — Production Backup/Restore Role-Parity Repair (2026-12-04)

## Incident / initial release HOLD
- The canonical automated daily 03:25 UTC backup produced a new encrypted DB archive on 2026-12-04 but did not produce a new successful **DB + private-media joined restore marker**. Read-only release check correctly returned `STALE_OR_NOT_PROVEN`.
- Sanitized backup failure category: `BILLING_BACKUP_DISPOSABLE_PG18_RESTORE_VERIFY_PG_RESTORE_ACL_ROLE_MISSING_EXIT_1`. Production PostgreSQL ACLs referenced newer commerce/G16/marketing/SMS roles that were absent from the isolated restore-check's legacy placeholder set. This was not missing production data or a missing PostgreSQL role on the live DB.
- Actual scheduled backup checkout: `/data/pos/ozzyl-billing-release-a00-20261114-57645113`; existing cron schedule and all other jobs were **not** modified.

## Narrow repair
- Extended existing `scripts/pilot-restore-check.mjs` with 15 known `ozzyl_*` placeholder roles from read-only live PostgreSQL metadata, all created **NOLOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS** in an ephemeral isolated PostgreSQL restore container. `ozzyl_app` and `ozzyl_cash_refund_executor` existing restore identities retained; no live roles, grants, ACLs, traffic or DB data changed.
- The existing `pg_restore --no-owner --exit-on-error` retains ACL restoration. **No `--no-acl` bypass** was introduced.
- Applied identical reviewed script to canonical source and the **existing scheduled backup runner**, verified source hashes match and every current `ozzyl_*` production role is represented. No new backup service, bucket, encryption key, retention rule or cron entry.

## Actual evidence
- `node scripts/v11-backup-restore-role-parity-readonly.mjs`: `BACKUP_RESTORE_ROLE_PARITY_PASS`, live roles 28; scheduled placeholder roles 26; missing 0.
- Existing backup/cron security unit tests 11/11 PASS.
- Independently restored the existing 2026-12-04 encrypted DB archive using patched `pilot-restore-check.mjs` into network-isolated ephemeral PG18: **RESTORE PASS**, 16 invoices, 16 payments, 8 shops, financial RLS 10/10, role ACL PASS; no production write.
- Using the existing scheduled backup service with its configured credentials and authorized path, performed one real encrypted DB+private-media R2 backup/download/checksum and isolated DB/media restore. Only upon child **exit 0** and validated paired receipt was its exact output appended to the existing secure canonical backup log. `PAIRED_DB_MEDIA_R2_BACKUP_PASS`.
- Independent read-only freshness check then returned `FRESH_DB_MEDIA_RESTORE_MARKER`, latest archive 2026-12-04T04:18:18.237Z; media objects 1, active metadata references 1. No fabricated marker, retention prune, data mutation, separate DB or production service restart.

## Guardrail
- Keep immutable restore evidence for historical runs. New future ACL roles should be explicitly reviewed and added to the disposable role list; do not dynamically grant the application or loosen ACL checks. Cron remains at 03:25 UTC.
- This repair only unlocks the **backup freshness condition** for the reviewed V11-04 business-focus sync migration. It does not certify the remaining V11 roadmap features.
