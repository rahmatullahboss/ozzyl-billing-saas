# A00 — Installed G16 role boundary and partial Serial event direct-SQL denial

**Date:** 2026-11-29. **Reviewed base:** GitHub Main `6c9175053e0ce2cdfe0a2be4a0fc0856431ace81`.
**Task branch:** `task/a00-g16-approved-writer-role-boundary-20261129`.
**Scope:** source-owned original authenticated Fastify/PG18 QA fixture plus mandatory marker assertion in existing harness. No application, SQL, database proposal, historical migration, Android, production or release admission changes.

## Exact executable scope

```sh
NODE_ENV=test node scripts/a3-232-g16-business-qa.mjs tracked-mixed
```

**Exit 0**, original authenticated tracked mixed business cases **3/3**, disposable PG18 cleanup PASS. Original source emits `A00_APP_CANNOT_ASSUME_APPROVED_WRITER_PASS`, and nested harness requires the exact marker. Original `A00_APPROVED_ROLE_DEFERRED_MIXED_COMMIT_DENIED_PASS` remains mandatory.

The test reads the *installed* PostgreSQL18 `pg_has_role` and `has_table_privilege` instead of treating source SQL grep as deployed proof. Actual expected grants for `ozzyl_app`:

| Privilege | Actual source-equivalent state |
| --- | --- |
| `SET ROLE ozzyl_g16_bill_poster` | **DENIED**; `pg_has_role(...,'SET')=false` |
| INSERT `invoice_order_partial_return_lines` | **ALLOWED at table level**, original ACTIVE `g16_partial_return_line_guard()` still enforced |
| INSERT `electronics_serial_partial_return_units` | **DENIED** |
| INSERT `electronics_serial_events` | **ALLOWED at table level**, original per-partial event trigger still enforced |

A first version of the test incorrectly expected no INSERT privilege on the two legacy tables. Actual PG18 proved those expectations false; corrected the *test assumption* rather than changing a legitimate production ACL. The original active G16 line guard and the canonical approved-poster route are not bypassed.

The test tries `SET LOCAL ROLE ozzyl_g16_bill_poster` from genuine runtime `ozzyl_app` PostgreSQL credentials, rejected **SQLSTATE 42501**. It then tries to insert a forged original `RETURNED` event against a real paid tracked mixed invoice line and real delivered original Serial unit, supplying a false partial-return event ID. The installed `g16_serial_partial_return_event_guard()` rejects **42501 / SERIAL_PARTIAL_RETURN_EVENT_UNPROVEN**. All 20 deterministic original Finance/Stock/Serial/Custody/COGS/Audit/Idempotency table snapshots remain unchanged.

## Admission boundary

The tests prove the ordinary runtime principal cannot assume the approved `NOLOGIN` posting role and cannot fabricate a directly associated partial Serial event using its legacy table grant. It does **not** simulate a privileged role/account compromise that can create an internally consistent but fictitious complete same-XID partition, or reconstruct authentic preexisting historical malformed data. A2 full seven-SQL semantic admission remains **HOLD**; independent R2 ciphertext restore and physical Android/printer/merchant UAT remain unmet. This is **QA-only**, no SQL or live Production write.
