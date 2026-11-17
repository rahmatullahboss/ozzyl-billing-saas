# A00 — Read-only running POS migration ledger SHA256 evidence (2026-11-17)

**Repository:** rahmatullahboss/ozzyl-billing-saas
**Review context:** A00 non-electronics integration (current review branch; source files under /data/pos/ozzyl-a00-non-electronics-final-20261116)
**Disposition:** RUNNING POS DATABASE READ-ONLY PREFIX MATCH, NOT GLOBAL MIGRATION APPROVAL.

## Independent source vs running PostgreSQL ledger audit

- Queried *only* public.schema_migrations(filename, checksum) in running Docker container ozzyl-billing-postgres-1 using psql with **PGOPTIONS=-c default_transaction_read_only=on**.
- The query did not attempt INSERT, UPDATE, DDL, advisory locks, migration execution or financial reads.
- Compared each recorded SHA256 (stored hex) against locally read original SQL bytes from the existing POS source tree, using Node crypto SHA256 and no mutation.
- **72/72 registered filenames and SHA256 exactly MATCH**.
- **0 missing source files, 0 checksum mismatches**.
- Highest registered filename: **086_auth_session_delete_lockdown.sql**.
- Registered filenames **087+ = 0**.
- Earlier production inspection confirmed the sole POS application DB ozzyl_billing; do not extrapolate this report to stopped Docker volumes, archived installations, another server, remote pilot/QA or any uninspected DB.
- All production data, installed schema and backup configuration were left unchanged. No manual backup or restore was necessary for a read-only review.

## What this evidence means and does not mean

This **one** current running POS DB has a verified immutable 72-file 001–086 historical prefix. Therefore no collision from 087+ was observed in **this** recorded ledger. It does NOT authorize numbered MUS 087–094, Electronics proposed 095–100, G10 provisional 079/cash split, G12 070, G13 074, G16 unnumbered physical-location schema, RI physical COGS/return SQL, or post-094 pharmacy. Several feature proposals are still in conflicting provisional namespaces.

Before any migration release:
1. Independently review exact applied filenames and checksums on **every** relevant pilot/QA/legacy/production source with correct ownership.
2. Resolve any existing site 087+ history via additive forward migrations; NEVER rename, overwrite, reorder, bypass checksums or rewrite an already-applied SQL.
3. Review candidate manifest, FORCE RLS, SECURITY DEFINER and restricted finance/stock executor grants; dry-run on restored populated and fresh disposable PG18, then replay to verify SHA.
4. Coordinate with Electronics PR #77 owner and Non-Electronics A00 current source; independent approval and rollback/failback requirements still HOLD.

**Production activation = NO-GO.** This evidence is a read-only finishing result, not migration authorization.
