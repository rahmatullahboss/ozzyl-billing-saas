# A00 — Populated historical 72 → 231 upgrade, atomic rollback and restore

Base Main: `b9a17c28c069b67f7ec5700f2aa0b15af6b4d47f`.

The existing 221-entry populated rehearsal did not cover the final 231-entry review-only packet. Extended the original isolated migrator QA with a dedicated `populated231` mode. It stages the exact 87 registered + 144 unadmitted forward sources, uses the original canonical migrator and historical synthetic tenant fixture, and checks the original 72 ledger names/hashes against the registered prefix.

Command:
```sh
env AGENT6_MIGRATOR_DISPOSABLE_QA=YES NODE_ENV=test node scripts/agent6-final-migrator-pg18-qa.mjs populated231
```

- Initial invocation before implementation rejected unsupported mode.
- First implemented populated 231 run: exit 0, 13.669s; original historical data upgrade/replay/restore PASS.
- Extended same mode with deliberate last-step SQL error in the disposable staged copy only. Actual second execution exit 0, 16.805s: `A00_NUMBERED_231_POPULATED_ATOMIC_ROLLBACK_159_PASS`. Full 159-entry attempted upgrade rolled back, original 72 filename/checksum rows and all nine historical fingerprint groups unchanged. The deliberately corrupted file was restored before actual successful migration.
- Real canonical upgrade: applied 159, skipped 72, final ledger 231.
- Replay: applied 0, skipped 231, no target schema modification.
- `A00_NUMBERED_231_POPULATED_72_HISTORY_AND_RESTORE_PASS`: 9 fingerprint groups, 2 synthetic tenants, 2 each users/shops/memberships/customers/invoices/invoice lines/invoice payments/catalog products, 4 stock movements. Exact historical selected fields, original 72 ledger and entire 231 filename/checksum ledger verified both after upgrade and after pg_dump/pg_restore.
- Disposable cleanup marker returned, git diff --check PASS.

The existing historical fingerprint function checks selected original invoice/product/stock fields; it is not exhaustive all-column/all-table parity. Restore is an isolated database in the same disposable PostgreSQL cluster with `--no-owner`, not independent disaster recovery or proof of every restored ACL. This is synthetic technical QA, not actual production-data restore or independent whole-V1 signoff. No registered SQL, production configuration, customer data or production deployment changed. The 144 proposals remain review-only, and all actual installation census/admission and physical-device gates remain distinct.
