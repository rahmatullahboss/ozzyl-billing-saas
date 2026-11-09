# A00 Master Coordinator — G01/G03 migration collision reconciliation

Date: 2026-11-09 Asia/Dhaka.
Repository: rahmatullahboss/ozzyl-billing-saas
Current canonical main inspected: `ab8df8bcef2692f4a9b188c126c77ea268686410`.
Inputs: `task/pos-g03-evidence-guard-20261109` (full G01/G04/G03 runtime), `00cc42a297fdf3ab9cab38c2b3ba96136414eff2` (agent02 migration numbering source, based on current main).
Result: isolated `integration/pos-g03-label-collision-resolved-20261109`. Merge commit SHA to be recorded independently after commit; **NOT main/production**.

## Actual migration mapping
- Canonical production 031 remains `031_label_print_preferences.sql`, exact contents retained. Never overwrite its live checksum.
- Former unreleased G01 `031_purchase_goods_receiving.sql` -> `032_purchase_goods_receiving.sql`.
- Former unreleased G01 `032_purchase_supplier_payables.sql` -> `033_purchase_supplier_payables.sql`.
- Former unreleased G04 `033_walkin_full_paid_policy.sql` -> `034_walkin_full_paid_policy.sql`.
- Former unreleased G01 `034_purchase_supplier_returns.sql` -> `035_purchase_supplier_returns.sql`.
- Former unreleased G03 `035_cashier_drawer_shifts.sql` -> `036_cashier_drawer_shifts.sql`.
- Former unreleased G03 `036_cash_drawer_source_guard.sql` -> `037_cash_drawer_source_guard.sql`.
- The six shifted SQL files are semantically identical to their original feature migrations; only the migration number in their SQL comments changed (including a comment reference to 036 in the 037 guard).
- `src/migration-manifest.ts` uses one and only one ordered entry per file, ending at 037. Obsolete old-numbered SQL files are removed from this new integration tree.

## Evidence on combined working tree before commit
- Native disposable PostgreSQL 18 full forward migrations **33 applied** and retry **33 skipped**, no failures; G01/G03 integration/unit **27/27 PASS**, 0 skip, including tenant/actor/refund source guard and supplier stock/payables.
- `tests/pos-next-migration-collision.test.ts`: **4/4 PASS**.
- `POS_RELEASE_STAGE=core npx tsx scripts/verify-pos-isolated-release.ts`: PASS, TypeScript, 8/8 stock guard, 18/18 operational tests and Vite/API build.
- Isolated Playwright Chrome batches **1, 4, 17, 18, 20, 21**: **12/12 spec files PASS** against six disposable PostgreSQL QA DBs, including latest label print, auth routing, G03 Cash Shift, G01 Supplier Purchase, G04 Walk-in and Tracked Orders/roles.
- No automatic browser-all or full finance-native-suite GO claim.
- Temporary QA databases dropped by each isolated runner.

## Agent03 frozen base / migration number decision
This merge is intended to form the coordinator-frozen feature *development* base, not a release-ready candidate. After the exact merge commit is recorded and latest origin/main has not introduced a later migration, coordinator may allocate **next unique migration 038** for Agent03 physical Cash Refund evidence only. Agent03 must receive the exact frozen full-runtime SHA, not reuse `00cc42a` (migration-only candidate). Agent03 must start a new task branch from that SHA and cannot edit 031 or 032–037 history. Agent02 should independently repeat upgrading a certified restored-production copy against this exact combined snapshot; no clean-database rehearsal substitutes for that gate. Agent04 remains HOLD until Agent03 is integrated.

## Release HOLD
Not yet verified: independent finance/security review, full native and all browser suites on final candidate, sanctioned production-copy data upgrade, real R2 encrypted DB+private media independent restore, shop hardware/UAT (physical merchant observations still NOT TESTED), release deployment, after-deploy health. Do NOT merge to main, alter production, invent real cash payouts, or claim GO based on these synthetic local tests.
