# Agent 6 — R6 Migration Governance: New G10/Pharmacy Relation Security

**Repository:** `rahmatullahboss/ozzyl-billing-saas`
**Current reviewed A00 SHA:** `0097c37c9756d04fc1d950f85edd27a6becd1c0d`
**Date:** 24 November 2026, Asia/Dhaka
**Decision:** **SCHEMA/RLS NEGATIVE TEST PASS — MIGRATION ADMISSION HOLD.**
**Authority:** A00 exclusively admits forward migrations and controls main, production and activation. Agent 6 makes no source writer, numbered migration or live SQL changes.

## Source-first reconciliation

- A00 advanced three commits from R5-tested `de25b91ebfdd02357c603ba5783a6d177354a2db` to the reviewed `0097c37c...`. The delta contains R5 documentation, Agent 4's **test-only** original Pharmacy reservation-versus-dispatch QA enhancement, Agent 5 interim independent QA v0.3/v0.4 reports and tracker. **No migration, candidate SQL, role-grant SQL or migration manifest delta** is present in the GitHub comparison.
- R5 is **already integrated into A00**; do not replay it as an unmerged feature. Earlier R2/R3/R4/R5 details and SHA pins remain applicable to the unchanged SQL.
- Canonical registered migrations: **87 unchanged**. Ordered pinned QA-only candidate manifest: **110 unchanged**. Current A00 successors: **9 unnumbered, NOT_ADMITTED** (Agent1 custody 1; Agent3 original CASH, immediate CASH and A00 ACL 3; Agent4 Pharmacy 5). Four **outside A00** legacy G10/Agent2 additional SQL proposals were included **only in disposable 13-overlay composition QA**, never numbered or merged.
- The newer Pharmacy QA records **three simultaneous reservation-first rounds** plus one **ordered** dispatch-first denial. Do not misrepresent the ordered fourth round as independently proven simultaneous dispatch-first. Independent Agent5 v0.4 still recommends NO-GO; no final freeze or installation rollout approval.

## Fresh independent disposable PostgreSQL 18 test

**Command:** `MIG_P0_DISPOSABLE_QA=YES NODE_ENV=test node overlay-a00-0097-rls-role-qa.mjs`
**Scratch verification script:** `/data/pos/agent6-mig-review-20261124/overlay-a00-0097-rls-role-qa.mjs`
**Script SHA-256:** `9bba0723d26f1a1b7366037cada8e9624a3484e44049081876ca89698c7692d9`.
**Source pin:** R5 independent overlay with A00 exact original+immediate CASH/ACL bytes cryptographically pinned; includes original Agent1/4 and unmerged G10/Agent2 verified test-only derivatives. Loopback random disposable PG18, no real tenant/customer/production data.

- Canonical `MIGRATION_PASS`: apply **87/87** original migrations; restart/replay **0 applied, 87 skipped**, all ledger rows unchanged.
- `BASE_110_PASS`: original **110/110** QA-only candidates in exact pinned order.
- **13/13** additional SQL overlays: `A1`, `G10-102`, `G10-103`, `A2-full`, `A2-positive`, `A3`, `A3-immediate`, `A4-claims`, `A4-handover`, `A4-partial_release`, `A4-customer_return`, `A4-owner_expiry`, `A00-ACL`. Original G10/Agent2 test wrappers were not mutated or admitted.
- Schema catalog: **68 added/modified constraints; 0 unvalidated; 9 initially deferred**. Five new SECURITY DEFINER functions had **0 PUBLIC EXECUTE**. Catalog comparison detected **no previously non-PUBLIC SECURITY DEFINER function widened to PUBLIC EXECUTE**.
- `SET CONSTRAINTS ALL IMMEDIATE` → transaction `ROLLBACK` → exact original 87-row migration ledger equality **PASS**. Disposable database stopped and cleaned. This proves schema composition and rollback, **not business posting**.

### Three new physical relations: RLS and direct role probes

| Relation | RLS | FORCE RLS | Owner |
| --- | --- | --- | --- |
| `g10_exchange_allocations` | **ON** | **ON** | `ozzyl_owner` |
| `g10_exchange_cash_refund_links` | **ON** | **ON** | `ozzyl_owner` |
| `pharmacy_g16_reservation_evidence` | **ON** | **ON** | `ozzyl_owner` |

New views `g10_classified_financial_events` and `pharmacy_g16_batch_claims` have `security_invoker=true`; the Pharmacy view additionally has `security_barrier=true`.

For each relation, executed `SET LOCAL ROLE` followed by a real `INSERT ... DEFAULT VALUES` attempt, isolating each expected failure in a disposable savepoint:

| Effective role | G10 allocation | G10 refund link | Pharmacy evidence |
| --- | --- | --- | --- |
| `ozzyl_app` | **42501 denied** | **42501 denied** | **42501 denied** |
| `ozzyl_g16_bill_poster` | **42501 denied** | **42501 denied** | **42501 denied** |
| `ozzyl_g16_correction_writer` | **42501 denied** | **42501 denied** | **42501 denied** |

**Critical interpretation:** `ozzyl_g16_bill_poster` has intentional `GRANT INSERT` on `pharmacy_g16_reservation_evidence` to support the existing restricted, original `pharmacy_g16_attribute_original_claim` trigger. `has_table_privilege(...,'INSERT')` returned **true** for this role, unlike the other eight combinations. Its no-context/invalid-field default-insert returned `42501`, but **this is not proof that a forged fully valid insertion with an authorized tenant context is impossible**. The source uses tenant-scoped FORCE RLS and a typed FK to original stock events, plus conservation checks; positive and hostile input tests on the exact final source are still needed. Do not disable the intentional writer grant based solely on the negative default-row result.

These are *database SQL role* probes, not logged-in authenticated Fastify tests and not proof of positive stock/finance/EMI posting.

## Installed ledger: one read-only environment

The existing explicit read-only inspection helper was rerun:

`NODE_ENV=test node --import tsx scripts/a00-inspect-deployed-ledger-readonly.mjs` → `READ_ONLY_RUNNING_PRODUCTION_LEDGER_PASS`, exit **0**, for recognized Compose project `ozzyl-billing` / database `ozzyl_billing`: **72 of 87 installed, 15 pending (087–101), 0 unknown filenames, 0 checksum mismatches, canonical prefix PASS, changedDatabase=false**. Other installations, including any alternate electronics `087–092` lineage, remain **NOT INSPECTED**. This single local DB check does not establish all-installation parity or authorize a migration.

## Outstanding admission/release holds for A00

1. Preserve original 87 SQL bytes/checksums and pinned 110-candidate manifest. Inventory **every authorized installation** read-only; reconcile alternate 087–092 history and any outstanding migration gaps. Determine a reviewed collision-free forward migration numbering/reservation plan **after** positive source acceptance; no guessed 102/103 registration.
2. Validate positive and negative restricted role/tenant/branch claims with genuine source-backed original Pharmacy reservation evidence and G10 finance returns in final identical-SHA database. This R6 SQL-negative test does not certify hostile valid-field insertion or full authenticated operations.
3. Agent 2 still needs original G16 physical handback+replacement serial and restricted G10 money/refund/internal credit + signed EMI, same atomic PostgreSQL transaction with original receipts, RLS, rollback, duplicate and funds conservation. The Agent2 G10 proposals remain external/QA-only.
4. Accept independent Agent5 exact-final-SHA QA after A00 freezes the combined source; latest v0.4 remains **NO-GO**. Respect external merchant, operator, signed Android and physical printing constraints.
5. Verify production's existing scheduled paired encrypted DB + private-media R2 receipts, applicable independent restore/recovery and owner-authorized rollback plan *before* production admission, without repetitive manual development backup or production SQL.

**Disposition:** **AGENT 6 R6 SCOPE COMPLETE / 3 FORCE-RLS TABLES + 2 INVOKER VIEWS VERIFIED / 9 NEGATIVE SQL INSERTS OBSERVED / MIGRATION ADMISSION HOLD**. No original migration, SQL proposal or source writer modification; no main/A00 merge, live database write, production migration, flag enable or deployment.
