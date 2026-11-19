# MIG-P0 — Independent G16 / MUS / Finance Migration Lineage Audit

> **Latest integrated-source delta:** See [MIG-P0 A00 57430dc4 audit delta](MIG-P0-A00-57430DC4-DELTA-20261119.md) for recalculated G16/GRN SHA256, current original-writer status, and per-installation HOLD. This document retains its earlier PR #110 source snapshot as historical evidence.

**Review date:** 2026-11-19 (Asia/Dhaka)  
**Repository:** `rahmatullahboss/ozzyl-billing-saas`  
**Audited exact code:** PR #110, `df71da64731c4aedb6f141a8087d70da9de07ca6` (draft, unmerged; base `529a6037c82ed8759b52d1bd364fe3d201ba20a9`)  
**Verdict:** **HOLD / NO-GO for migration admission, activation and deployment.**  
**Authority:** No production SQL execution, production write, live feature enablement, existing applied SQL edit, applied migration-row edit or main merge was authorized or performed.

## 1. Exact lineage boundaries

- At the 2026-11-19 GitHub inspection, **`main` contains 72 manifest entries ending at `086_auth_session_delete_lockdown.sql`**.
- The PR #110 source branch contains **87 entries ending at `101_commerce_shop_capability_authority.sql`**: MUS/Pharmacy `087–094`, Electronics `095–100`, shop-capability `101`. These 15 entries are **not on `main` and not applied to the inspected running POS database**.
- G10 `sql/candidates/102_g10_non_cash_exchange_allocation.sql` and `103_g10_physical_cash_split_evidence.sql` are staged **without manifest enrollment**.
- Four G16/MUS/Finance SQL files are unnumbered, outside the manifest, and not admitted.
- `src/migrate.ts` authenticates recorded `schema_migrations(filename,checksum)` against source SHA256, denies unknown filenames, mismatched bytes, numeric collisions and historical gaps, and applies recorded source in a transaction with advisory locking. Historical exception for `065` followed by `080` is narrowly pinned to a checksum-verified 62-record lineage.

### Historical namespace conflict register — **six collisions**

| Number | Historical Electronics proposal | MUS proposal at same number | Disposition |
|---|---|---|---|
| 087 | `087_showroom_emi.sql` | `087_product_selling_unit_profiles.sql` | Old proposal cannot be silently applied/renumbered |
| 088 | `088_customer_invoice_shares.sql` | `088_invoice_selling_unit_snapshots.sql` | HOLD |
| 089 | `089_electronics_serial.sql` | `089_physical_pack_allocations.sql` | HOLD |
| 090 | `090_customer_invoice_nonrevoking_links.sql` | `090_mixed_bundle_invoice_snapshots.sql` | HOLD |
| 091 | `091_pos_transactional_sms.sql` | `091_scale_plu_weight_checkout.sql` | HOLD |
| 092 | `092_pos_sms_restricted_roles.sql` | `092_pharmacy_batch_custody.sql` | HOLD |

The PR #110 proposal puts Electronics in `095–100` and MUS in `087–094`; **this is conditionally compatible only if every relevant installed history proves the new lineage can be admitted**. One verified running database with no 087+ does not certify other sites. If any historical installation applied the older Electronics 087+, require an owner-reviewed **additive site-specific bridge**, preserving recorded filename and checksum; never overwrite or disguise history.

## 2. Per-installation and environment audit matrix

| Environment / identity | Access/evidence at this review | Applied ledger vs PR #110 source | Decision |
|---|---|---|---|
| Running Ozzyl Billing PG18, Docker compose project `ozzyl-billing`, container `ozzyl-billing-postgres-1`, database `ozzyl_billing` | **Fresh read-only** SELECT of `schema_migrations`; source SQL SHA256 comparison | **72/72 MATCH**, 0 unknown, 0 mismatch, last 086, **0 applied 087+**; 15 PR #110 manifest entries pending | **Compatible 001–086 prefix only**; NOT a migration admission |
| Same PG18 cluster: database enumeration | Fresh `BEGIN READ ONLY` system catalog SELECT | Application database `ozzyl_billing` and administrative database `postgres`; no other app DB identified **in this container** | No inference about other containers/servers |
| `ozzyl-billing-local-postgres-1` stopped QA container | Docker inventory only; **stopped** | Ledger inaccessible/not audited; no stopped volume mounted or mutated | **HOLD / unknown** |
| Other historical stopped Ozzyl QA PostgreSQL containers / volumes | Docker inventory only; no operator-approved ledger traversal of archived state | No applied filenames, checksum or original applied order certified | **HOLD / unknown** |
| Pilot installations, other VPS, backup-restored schemas, independent QA databases | No identifiable authorized SQL endpoints or installation inventory supplied | Unverified; cannot claim absence of 087+ | **HOLD / explicit access and inventory blocker** |
| Synthetic G16 PG18 container `migp0-g16-pg18-20261119`, database `g16qa` | Created disposable/isolated PG18 on loopback 127.0.0.1:55796; removed after testing | Fresh **87 apply**, replay **0 apply / 87 skip**; location + active-sale candidates only | **Test fixture PASS**, not an installation |
| Synthetic G16 Finance PG18 container `migp0-fin-pg18-20261119`, database `g16finqa3` | Created disposable/isolated PG18 on loopback 127.0.0.1:55587; removed after testing | Fresh 87 apply; location + Finance candidate only | **Test fixture PASS**, not combined/live certification |

No production database schema, table, row, migration record, role, finance balance, feature flag or backup was changed. Disposable PG18 containers were stopped using `docker stop` and `--rm` removed them.

## 3. Exact SHA256 source evidence — PR #110 `df71da64731c4aedb6f141a8087d70da9de07ca6`

| Candidate SQL (in `sql/candidates/`) | SHA256 (whole file, bytes) | Size |
|---|---|---|
| `g16_location_runtime_UNNUMBERED.sql` | `7f17917a49a75bef9198cc533c4a63943b39f1524ae805efdb2f4186bf43c571` | 21,327 bytes |
| `g16_active_immediate_sale_UNNUMBERED.sql` | `6eeba47055f11aa78302707fa73d0fbb2827f74878bf1c9d82e9849aecf55794` | 13,984 bytes |
| `a00_mus_serial_piece_counts_UNNUMBERED.sql` | `1a0165bc7c673ae89fc643a59086bc5cdf6b30961181cbb69afd870ed9ac5048` | 4,431 bytes |
| `g16_finance_origin_guard_UNNUMBERED.sql` | `c621047d16d9e8a0a5805280b04ab81cb379adec7643776dea65b6b8e19cf8e5` | 6,084 bytes |
| `102_g10_non_cash_exchange_allocation.sql` | `dc0f0d48f002c349fba663bc4a9d7edc75e82dc907874bc6e68dab1f769e00dd` | 11,176 bytes |
| `103_g10_physical_cash_split_evidence.sql` | `1e35d976c1379519cdb36a88bd56009572d07339253d3ac4f7b310ba5f662a96` | 9,711 bytes |

These hash values describe candidate bytes at the **audited PR #110 SHA**, not approved production migration identities. Do not edit existing `sql/087–101` files or recorded checksum rows to resolve later conflicts.

## 4. Reviewed SQL dependency and admission proposal (NOT RESERVATIONS)

| Illustrative future number | Proposed source | Actual dependencies / gating |
|---|---|---|
| 102 | Already-staged G10 exchange allocation | Canonical 027 refund/return and noncash Finance classification; restricted exchange executor, original writer approval |
| 103 | Already-staged G10 physical split | 102 + 038 original cash payout and shift/Finance ownership; may alter prior index/constraint, requires historical data rehearsal |
| 104* | Byte-identical copy of `g16_location_runtime_UNNUMBERED.sql` | Admitted canonical schema/stock/tenant roles; independent Security/Stock review, FORCE RLS, provenance of existing stock and reservations |
| 105* | Byte-identical copy of `g16_active_immediate_sale_UNNUMBERED.sql` **only after owner-corrected contract** | 104 and 097 Electronics; existing canonical invoice/stock/payment writer, restricted definer role, exact branch resolution |
| 106* | Byte-identical copy of `a00_mus_serial_piece_counts_UNNUMBERED.sql` | 087/088 MUS snapshot + 097 Electronics triggers; counts only serialized pieces, does **not** prove physical pack custody |
| 107* | `g16_finance_origin_guard_UNNUMBERED.sql` **requires revision before enrollment** | 104 + 036/038 Finance original writers, reconciled invoice/payment BEFORE INSERT contract, refund/void/shift owner signoff |

*Numbers **104–107 are explanatory placeholders only**. They have not been centrally reserved, copied into `sql/`, or added to the manifest. They are not globally certified free across all live/stopped/remote installation histories and pending parallel agent proposals. If 102/103 remain candidates, adding 104+ while skipping them violates prefix semantics; A00 must allocate the single globally serialized lineage after actual installed-ledger reconciliation and independent owner review.

**Critical: unconditional byte-identical admission cannot be recommended for the Finance SQL**: the exact tested SQL presently conflicts with the canonical writer; retain its SHA as an immutable review snapshot, then propose a new, independently reviewed **new candidate** with its own hash/number after the original source transaction contracts are fixed.

## 5. Concrete blocker: ACTIVE invoice and payment writer cannot coexist with Finance guard

- Existing `src/app.ts` inserts `invoices` without `issue_branch_id`. The G16 active-sale function subsequently updates `issue_branch_id` **after** INSERT, while `g16_fin_invoice_source_guard` requires it **BEFORE INSERT** whenever G16 mode is ACTIVE.
- Original payment INSERT omits `collected_branch_id`, and the G16 stamp happens **after** payment INSERT. `g16_fin_payment_source_guard` demands collection branch **BEFORE INSERT**.
- Thus Finance's 23 isolated synthetic PG18 passes and location+active-sale's 33 PG18 passes **do not prove the four candidates operate together**. The source owners must pass authenticated original Fastify checkout/payment/void/refund/shift/return in the same PG18 database with both BEFORE INSERT guards, atomic stock/money and replay/rollback. Never disable or weaken the Finance guard simply to pass.
- `g16_active_immediate_sale_UNNUMBERED.sql` assumes `electronics_product_profiles` and `electronics_serial_units` for grants. Ordering it before 097 fails even if location runtime's compatibility block tolerates absent Electronics tables.
- The MUS serial function updates guard functions, but no exact Carton→Box→Piece sealed-piece membership/open/repack custody proof yet exists; unsupported operations remain fail-closed.
- G10 103 includes `DROP INDEX` and candidate 102 adjusts method checks. Need populated historical constraint/rebuild, payout-authorization, Finance/report and rollback proofs before any admission.

## 6. Independently executed checks (exact audited PR #110 source)

All commands below executed in the isolated checkout `/data/pos/ozzyl-a00-g16-mus-serial-fin-hold-20261119` on 2026-11-19.

| Command / check | Result |
|---|---|
| `git rev-parse HEAD` | `df71da64731c4aedb6f141a8087d70da9de07ca6` |
| `node --import tsx scripts/a00-inspect-deployed-ledger-readonly.mjs` | **PASS:** running `ozzyl_billing`, 72/72 SHA256 and filename match, no applied 087+; no writes |
| `node --import tsx --test tests/a00-g10-candidate-namespace.test.mjs` | 3 PASS, 0 FAIL |
| `node --test tests/a00-electronics-mus-namespace-audit.test.mjs` | 4 PASS, 0 FAIL |
| `node --import tsx --test tests/cp80-forward-only-migrations.test.ts` | 6 PASS, 0 FAIL |
| `node scripts/a00-audit-electronics-mus-namespace.mjs --strict` | **Expected exit code 2**, deliberately detects six historical collisions and refuses strict certification |
| `G16_QA_PORT=55796 node --import tsx scripts/g16-pg18-runtime-qa.ts` | **33/33 PASS**, disposable PG18; canonical 87 apply + location/active-sale SQL, real Fastify HTTP, tenant RLS, restricted grants, concurrency |
| `DATABASE_OWNER_URL=postgres://postgres@127.0.0.1:55796/g16qa DATABASE_URL=postgres://ozzyl_app@127.0.0.1:55796/g16qa DATABASE_APP_PASSWORD=qa NODE_ENV=test node --import tsx src/migrate.ts` | **PASS:** same disposable database, 0 applied/87 skipped, checksum-replay no-op |
| `node --import tsx scripts/g16-finance-pg18-qa.ts` | **23/23 PASS** on a *different* disposable PG18 with location + Finance SQL, synthetic finance source events, not real checkout |

The G16 QA database used `docker run -d --rm --name migp0-g16-pg18-20261119 -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=g16qa -p 127.0.0.1:55796:5432 postgres:18`.  
The Finance QA database used `docker run -d --rm --name migp0-fin-pg18-20261119 -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=g16finqa3 -p 127.0.0.1:55587:5432 postgres:18`.  
Both are disposable localhost-only fixtures with trust authentication; **never use these credentials or commands on actual installations**. Stop each temporary container with `docker stop <the exact task container>` when complete; cleanup was confirmed here.

### Checks NOT certified

- No operator-approved complete inventory/history of all pilot, QA, archived, remote and stopped POS installations.
- No populated historical **72→87 + 102/103 + four proposed SQL** upgrade, source-data reconciliation, cross-installation checksum, unknown-history or intentional checksum-mismatch replay in one integrated PG18 fixture during this review.
- No exact full four-candidate combination under the genuine original checkout/refund/shift HTTP writers; active Finance incompatibility is already identified.
- No independently certified downgrade, schema failback/recovery/restore under the combined migrated state.
- No final same-SHA approval from independent original Schema, Stock, Finance and Security owners.
- No production migration, feature activation, or deployment.

## 7. Required next-owner decisions and release HOLD

1. **A00 + installation operators:** inventory each authorized POS installation including pilot, QA, stopped/archived volumes and restored backups. Supply environment ID/host, PostgreSQL major, `schema_migrations` filenames, checksums, **applied order**, actual schema markers and original source lineage using read-only transactions. Never assume every site matches the 72/72 production prefix.
2. **Migration/Schema owner:** reserve one noncolliding global namespace only after reconciling all historical `087–092` proposals and G10 102/103. Any site with divergent installed 087+ requires an additive bridge, not a checksum mutation. Prevent concurrent branches reserving the same number.
3. **Canonical Stock + Finance owners:** change the **original authorized writers** so ACTIVE invoices/payments supply verified branch IDs at the earliest permitted INSERT; cover tracked reservations, GRN, partial delivery, returns, void/refund/cash shifts and exact serialized pack movements. Never add shadow inventory or Finance ledgers.
4. **Security owner:** independently review all `SECURITY DEFINER` search paths/session identity, login/NOLOGIN grants, role inheritance, row-level and FORCE RLS, restricted cashier/shop permissions and immutable historical event protections.
5. **Independent QA:** isolated PG18 fresh + populated upgrade from each *verified* historical family; checksum replay and malicious mismatch rejection; permission revocation, tenant isolation, concurrency, rollback, forward-only failback and separately verified restore; exact final code SHA and hashes. Repeat only high-risk affected suites, but do not omit required negative/financial tests.
6. **A00 release integrator:** obtain genuine explicit original Schema/Stock/Finance/Security approvals on one final exact SHA, only then propose manifest admission. All G16/MUS/Finance flags remain OFF pending other functional/hardware release gates.

**Final disposition: MIGRATION LINEAGE NOT CERTIFIED — HOLD.** Source-only audit is useful evidence, **not** operator approval, production migration authority, schema admission or permission to activate G16.
