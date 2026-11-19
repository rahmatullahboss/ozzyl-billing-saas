# MIG-P0 — All-installation forward-only migration readiness (NO-GO)

**Date:** 2026-11-19 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Baseline:** Draft PR #110, A00 integration `57430dc41c4efe8afe1d0869d999433ce9e2c6f3`, merged into the existing independent audit branch without rewriting migration SQL.  
**Existing audit lineage:** `MIG-P0-INDEPENDENT-LINEAGE-AUDIT-20261119.md` and `MIG-P0-A00-57430DC4-DELTA-20261119.md`.  
**Decision:** **HOLD.** This is a source/security review and per-installation discovery checkpoint, not permission for schema admission or release.

## 1. Exact source inventory and historical sequence

- `src/migration-manifest.ts` has **87 explicit entries**, latest `101_commerce_shop_capability_authority.sql`. Numeric gaps are intentional and not evidence of missing applied migrations.
- The running production ledger has **72** entries, all filename + SHA256 matches, ending at `086_auth_session_delete_lockdown.sql`; **087–101 are not installed there**. This is **only one database**.
- The installed migrator checks recorded filename and immutable SQL SHA256, rejects unknown versions/collisions/gaps, and uses a single transaction/advisory lock. A narrowly defined prior 065→080 exception is checked only after checksum verification. `applied_at` alone cannot prove exact original DDL application order when a batch shares a timestamp; obtain original signed migration/executor receipts.
- Existing historical Electronics **087–092** and new MUS **087–092** conflict by number: `showroom_emi/product_selling_unit_profiles`, `customer_invoice_shares/invoice_selling_unit_snapshots`, `electronics_serial/physical_pack_allocations`, `customer_invoice_nonrevoking_links/mixed_bundle_invoice_snapshots`, `pos_transactional_sms/scale_plu_weight_checkout`, `pos_sms_restricted_roles/pharmacy_batch_custody`.
- Re-mapped Electronics **095–100** are conditionally valid **only if every installation has an authenticated compatible history**. Any legacy 087–092 Electronics record requires **new additive owner-reviewed site-specific bridge SQL**, never a mutation/renumber/alias of the applied row or file.

### Source-only candidates; none enrolled

| Source | Review status | Dependency |
|---|---|---|
| G10 `102_g10_non_cash_exchange_allocation.sql` | Byte-exact from original 079 candidate; SHA256 `dc0f0d48f002c349fba663bc4a9d7edc75e82dc907874bc6e68dab1f769e00dd` | Original 027 refund, noncash Finance authority |
| G10 `103_g10_physical_cash_split_evidence.sql` | Byte-exact original proposal; SHA256 `1e35d976c1379519cdb36a88bd56009572d07339253d3ac4f7b310ba5f662a96` | 102, original 038 cash refund, populated index/constraint review |
| G16 location `g16_location_runtime_UNNUMBERED.sql` | **HOLD**, A00 current-source SHA256 `790d535ab83f88e2a34b7bfad68ce929a6855c2fac1be14c16e6c83714d04946` | Verified branch/location opening provenance and FORCE RLS |
| G16 active `g16_active_immediate_sale_UNNUMBERED.sql` | **HOLD**, SHA256 `86f6c1e845a10b5ef4f25139bb413c0ca2d600147e92bd3fd9b6f82aec9afe84` | Location, Electronics 097, pre-INSERT Finance source |
| G16 `g16_original_grn_UNNUMBERED.sql` | **HOLD**, SHA256 `3c2a2d00371d57720bbdf64f55b93300ad1eee81b11dfeae15a3a7e5b2e43a4c` | Original 032 accepted GRN, stock conservation |
| Finance `g16_finance_origin_guard_UNNUMBERED.sql` | **HOLD**, SHA256 `c621047d16d9e8a0a5805280b04ab81cb379adec7643776dea65b6b8e19cf8e5` | Original checkout, due collection, refunds, void, shift, bank |
| MUS serial `a00_mus_serial_piece_counts_UNNUMBERED.sql` | **HOLD**, SHA256 `1a0165bc7c673ae89fc643a59086bc5cdf6b30961181cbb69afd870ed9ac5048` | MUS 087/088, Electronics 097; piece counts != custody |

**In-flight agent candidate changes (not an approved immutable baseline):** STOCK-P0 has additional original reservation/handover/GRN SQL in its dirty isolated worktree; FIN-P0 has uncommitted original-payout/Finance changes; SERIAL-P0 has `serial_p0_physical_membership_UNNUMBERED.sql` and uncommitted custody changes. Re-read committed exact SHA and recompute byte hashes **after** their owner submissions. Do not copy or enroll these drafts.

## 2. Read-only environment readiness

| Environment | Observed immutable history | Decision / unresolved evidence |
|---|---|---|
| Running `ozzyl-billing-postgres-1`, `ozzyl_billing` (PG18) | **Fresh read-only** existing safe auditor: 72 recorded, 72 source matches, 0 unknown, 0 checksum mismatch, valid prefix, 15 pending 087–101 | **Historical prefix compatible; migration HOLD.** No authority for 102+ |
| Stopped `ozzyl-billing-local-postgres-1` | Container existence observed; no permitted offline ledger read | **UNKNOWN/HOLD.** Operator must authorize immutable volume-copy audit; do not start the original |
| Five active agent-owned disposable PG18 containers: FIN order/payout/COGS, STOCK, SERIAL | Docker inventory only, **not installed production/pilot lineages** | **QA fixtures / NOT CERTIFIED as installations.** No cross-agent DB access or reuse |
| Two stopped STOCK-P0 ephemeral PG18 containers | Exited; no ledger provenance | **QA fixtures / UNKNOWN**, do not restart or mutate |
| Archived/stopped installations, prior pilot databases, separate VPS, other PostgreSQL clusters, restored backups | No complete operator-authorized installation register | **UNKNOWN/HOLD**. Require each DB identity, major, current role, exact ledger, source SHA, original sequence receipts, schema signatures and backup family |
| Local QA default `127.0.0.1:55492/ozzyl_billing` | Read-only probe failed `ECONNREFUSED`; no ledger | **UNREACHABLE/HOLD**; no synthetic claim |

**Never generalize the 72/72 result.** The inspected Docker production instance does not prove any stopped, second-server or backup-restored database. No unknown site is considered empty.

## 3. Reviewable operator audit tool — no default target

`scripts/mig-p0-audit-installed-readonly.mjs` is a **metadata-only, explicit-opt-in** inspector. It requires authorized installation ID, exact expected hostname/database/optional username and a supplied audit-only credential. It rejects elevated SQL login roles (superuser, BYPASSRLS, CREATEDB, CREATEROLE), uses `BEGIN ... READ ONLY` and rolls back; it does not migrate or modify schema, finance, flags or source. Results include count, filename+source SHA comparison, unknown/mismatch/collision/gaps, PostgreSQL version, aggregate RLS/FORCE RLS status and explicit **uncertified original application order**. It never prints the connection URL/password.

Operators must provide `MIG_P0_INSPECTION_APPROVED=1`, `MIG_P0_INSTALLATION_ID`, `MIG_P0_EXPECTED_HOST`, `MIG_P0_EXPECTED_DATABASE`, `MIG_P0_EXPECTED_USERNAME` and `MIG_P0_READONLY_URL` through a protected environment for **each** installation, then execute `node --import tsx scripts/mig-p0-audit-installed-readonly.mjs` separately. Approval is for read-only metadata inspection only, not migration, roles or activation.

## 4. Single global additive DAG — not numbered or reserved

1. Preserve immutable 001–086 and each site's signed original applied filename/checksum/order.
2. Reconcile whether each site applied any alternate 087–092. Resolve lineage by **approved additive bridge** when necessary. Only then determine conditional 087–101 source compatibility.
3. Keep 102→103 as unregistered G10 proposals until original refund/payout owners approve both and populated database + index/constraint evidence exists.
4. G16 Location → original GRN/receiving + reservation/handover → active checkout with verified pre-INSERT Finance branch → refunds/void/cash shift/bank settlement; preserve the same original scoped transactions.
5. Serial physical Carton→Box→Piece membership + IMEI exact custody is a *distinct* owner candidate, not inferred from piece-count SQL or a planner.
6. A00 exclusively allocates collision-free later numbers **after** all distinct site histories and approved source SHA are frozen. Do not skip a held 102/103 when enrolling later numbers under current prefix rules.

No new numbered SQL file, manifest entry, existing SQL rewrite, changed checksum, **production permission grant** or production mutation is part of this PR. The disposable PostgreSQL QA creates synthetic isolated roles only.

## 5. Verification performed and uncompleted acceptance

**Run now:** `node scripts/a00-audit-electronics-mus-namespace.mjs`: six historical conflicts, strict release HOLD. `node --import tsx scripts/a00-g10-candidate-namespace-check.mjs`: 102/103 byte-exact, unique and *unregistered*. `node --import tsx --test tests/a00-electronics-mus-namespace-audit.test.mjs tests/cp80-forward-only-migrations.test.ts tests/a00-g10-candidate-namespace.test.mjs`: **13/13 PASS**. `node --import tsx --test tests/mig-p0-readonly-installed-ledger.test.mjs`: explicit-target, guard, 72-prefix, old 087 collision, checksum drift, gap, privileged login, READ ONLY and empty-table tests (see command receipt). **Live PostgreSQL inspection was read-only**; no DDL/Finance/stock/flags changed.

**Actual disposable PG18 rehearsal now completed:** `OZZYL_ELECTRONICS_DISPOSABLE_QA=YES node scripts/verify-electronics-disposable-pg18.mjs migration` — PASS 87 fresh, 0/87 replay, forced RLS, grants, tenant scope, and container cleanup. `MIG_P0_DISPOSABLE_QA=YES node --import tsx scripts/mig-p0-populated-pg18-rehearsal.mjs` — PASS canonical 72-entry historical source with two synthetic tenants/users/memberships; backup72 SHA256 `1ba5fb4fda2ef95e8a6cf3b4fe379b8c2b7a9900fb73444574cdc4a749c88ae3`; canonical migrator 15 applied / 72 skipped; replay 0 applied / 87 skipped; synthetic PostgreSQL 18 custom-format backup + restore of populated 87 source SHA256 `352936143f67a2d8f661b025b4344b2c14a2dac501a5b5c3ae411b88049af408`; deterministic third-DDL abort with transaction-wide rollback; untouched 72-entry ledger and user/shop/membership fingerprints; successful forward retry; unique disposable container cleaned. Backup hashes are **one-run synthetic evidence**, not production backup receipts.

**Reused exact-source evidence:** Earlier PR #110 A00 `57430dc4` local PG18 G16 immediate + original GRN 34/34 + 11/11 according to its source-owned review; **not** equivalent to combined per-installation certification. Previously separately verified Finance was on a different isolated PG18 and cannot certify co-existence.

**NOT certified:** any *installed divergent* historical Electronics 087+ family, real installed-populated backup lineage, G10 candidate 102/103 or unnumbered G16/Finance/physical serial SQL on one exact final source SHA; candidate-level original-writer refund/stock/IMEI state, branch role/revocation, FORCE RLS, NOLOGIN/SECURITY DEFINER grant review, cash/stock reconciliation and concurrency. The successful 72→87 synthetic upgrade/backup/restore proves only **canonical 87-prefix behavior in synthetic PG18**, not unknown live schemas, historical order or new candidate admission. Those outstanding flows require authentic approved source contracts, exact fingerprints and genuinely populated divergent-lineage fixtures; no guessed SQL or fake PASS.

## 6. Unresolved owners and sign-offs

1. **Installation operator:** complete permitted environment inventory, per-DB *original* migration row and immutable source SHA, historical applied order, stopped-volume inspection authorization and per-site schema family.
2. **A00 schema/migration owner:** freeze one global namespace; approve noncolliding site-specific bridges for old Electronics 087–092, settle proposed 102/103 and all newer agent candidates.
3. **G10 original Finance/refund owner:** 102/103 payout and populated index/constraint proof; no shadow ledger, no cash source guessing.
4. **G16 original Stock/Finance owners:** finalize receiving, reservation, partial handover/return/void/refund, collection/drawer and bank settlement writers at one exact SHA.
5. **Serial owner:** original GRN-linked sealed carton/box/piece/IMEI custody, opening/repacking, returns, no double sale; approved additive schema.
6. **Security/DB owner:** independently sign RLS/FORCE RLS, least-privilege grants, role revocation, immutability, tenant isolation, recovery and idempotency.
7. **Independent PG18 QA and A00 release owner:** canonical 72→87 synthetic rehearsal now PASS; complete the **remaining** populated divergent historical-family and all final G10/G16/Finance/Serial candidate fresh/upgrade/replay/rollback/backup-restore matrix on exact approved code/SQL bytes; hold all live migration/feature activation/deployment.

**Final disposition: MIG-P0 HOLD.** This branch is strictly review/test/audit source. No production migration, feature flag, grant, deployment or approval was performed.
