# Agent E — expanded combined migration admission (HOLD, 2026-11-21)

Exact A00 combined source: d5d7f9877225d3e5e91293ba881141ecf6aad9ee. Main: bf792fff7ca4bcc079bc652b1770ef7f2d347340. Both were refetched and unchanged at the end of this run. Previous Agent E proposal 70ce83d7 is already an ancestor; local task branch was fast-forwarded. Published A/B/C/D heads 2a938506, f0b933ea, cf36e1b6, 4836d3a8 are all ancestors of the combined source.

## Exact inventory and changes

[Exact-hash manifest](MIG-P0-A00-D5D7F987-MANIFEST-CANDIDATE-20261121.json) now covers 87 registered and 20 nonadmitted candidates (18 G16/serial/finance unnumbered + G10 102/103). All 87 registered SQL bytes and previous 17 candidate bytes match the previous verified source; three additive files only:
- g16_paid_unhanded_return_UNNUMBERED.sql — afc2ed7fa09f4f2dd6bdb15b1c8064df00e1e5909aa8e7e0f677fe5f6580c182
- g16_cash_shift_handover_UNNUMBERED.sql — 59f499ba6128ab2c87e9c9e1d2a2714d6795caf95dcff832aed663568e5b12fe
- g16_count_trigger_acl_UNNUMBERED.sql — 84f5a67aedd1bc46e7e1c64dd1e3ec46011bd58e2afd3cb398781e44f29946d4

A00 embedded sourceSha remains 4d129891... despite appended candidates; exact actual git object d5d7f987 and all 18 manifest file hashes are independently validated. Ordering in the proposal is unchanged through original cycle count, then the three new candidates. Cash-shift writer depends on original branch/finance authority; paid unhanded return depends on tracked-order/finance guard; count trigger ACL must follow the original count trigger. No production numbers allocated.

## Stronger executable PG18 admission QA

- Source/ledger unit tests 11/11 PASS; exact working-tree file bytes checked before connecting to any QA DB.
- Existing rehearsal expanded to use an exact copy of canonical migrate.ts and config.ts in a private temporary directory; only the temporary copy of the manifest is extended with synthetic QA-only filenames 900..919. These identities are never production proposals or actual repository registrations. No environment production URL is used: owner/app URLs and password are explicitly generated for a dedicated disposable loopback PostgreSQL 18 container, opt-in required.
- Fresh real runner installed all 107 entries and replay applied 0.
- Populated original 72 -> 87 -> 107; 20 applied, 87 skipped; checksum ledger verified exactly; replay 0 applied / 107 skipped. Customer, invoice, original payment/finance, stock and original serial fixture fingerprints unchanged.
- Injected division-by-zero in the last temporary migration only: expected SQLSTATE/message; all candidate ledger rows and earlier DDL/role creation rolled back. Restored the exact temporary bytes, retry succeeded. Original standalone 103 transaction escape remains reproduced separately; QA derivative retains exact approved-for-review hash (not approved for admission).
- Unsafe pre-existing LOGIN role named ozzyl_g16_shift_handover_writer rejected with expected G16_SHIFT_HANDOVER_WRITER_ROLE_UNSAFE; original role untouched, original ledger/fingerprints unchanged, new handover relation absent. Synthetic conflicting role removed only inside disposable QA; subsequent retry tested.
- Selected nine FORCE-RLS tables, four least-privilege NOLOGIN roles, seven protected SECURITY DEFINER commands with expected owners, safe search paths, PUBLIC denial, ordinary app EXECUTE only for the intended command entrypoints, no app role membership. Both handover metadata tables app read-only (no INSERT/UPDATE column grants, DELETE/TRUNCATE); writer insert-only with no UPDATE/DELETE/TRUNCATE. New writer has zero membership edges. Both cycle count invoker trigger and handover immutable trigger deny PUBLIC/app execute. These are selected catalog assertions, not complete adversarial function or production-data certification.
- Divergent six historical Electronics 087–092 actual archived SQL, 78-row installed synthetic ledger: real migrator rejects without changes. No actual divergent upgrade is represented as passing.
- Final rehearsal exit 0: 14 named PASS checkpoints, final PASS, container cleaned; temporary QA runner removed. Existing 87-file repository manifest, candidate originals, original 103, all applied ledger rows and production untouched.

Commands:
- node --import tsx --test tests/mig-p0-candidate-admission.test.mjs tests/mig-p0-readonly-installed-ledger.test.mjs
- MIG_P0_DISPOSABLE_QA=YES node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs

## Remaining exact dependencies (no approval inferred)

| Target | Evidence / decision |
|---|---|
| Running production | Previous same-day read-only 72/72 exact, 15 pending through 101, no mismatch; reused because registered bytes unchanged; not freshly queried in this turn |
| Fresh / populated disposable PG18 | 107 entries with temporary QA-only manifest PASS |
| Divergent synthetic historical 78-entry | Fail closed; no upgrade bridge approved |
| Stopped local PG, legacy PG16/platform, other installations | No operator register/authorized ledger/immutable snapshot; UNKNOWN; do not start |
| G10 derivative | Finance and A00 approval still absent; original and [derivative](G10-103-ATOMIC-DERIVATIVE-QA-ONLY-20261121.sql) hashes unchanged |

Finance/A00: explicitly approve original 103 SHA256 1e35d976c1379519cdb36a88bd56009572d07339253d3ac4f7b310ba5f662a96 -> atomic derivative 47457a0fcdd58611ee49d7496a2a481df6281a2c66132deb848ef3f03b92144f following 102, after original financial workflow review. Agent C's settlement handoff remains partial and is not such approval.
Operator: provide exhaustive relevant installation list and authorized READ ONLY history or immutable copies. If an actual divergent history is found, coordinate additive migration bridge from actual schema/data, not synthetic guesswork. A00/Agent F: independent exact combined business/security acceptance, final candidate freeze, number allocation, and actual installed populated evidence remain gated; no claim that sealed sale, special custody or final finance acceptance is complete. Re-evaluate any new source delta before admission.

No production write, production backup, main merge, deployed flag change, historical checksum rewrite or stopped database start.
